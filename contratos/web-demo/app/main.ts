/**
 * Web de prueba: conexión Phantom ↔ contrato Catán en devnet.
 * Esto es la base de conexión que la UI del compañero puede reutilizar.
 */
import * as anchor from "@coral-xyz/anchor";
import idlJson from "../../target/idl/catan_game.json";
import {
  PublicKey,
  Connection,
  LAMPORTS_PER_SOL,
  SystemProgram,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";

const IDL = idlJson as any;
const PROGRAM_ID = new PublicKey(IDL.address);
const RPC_URL = "https://api.devnet.solana.com";
const RECURSOS = ["madera", "arcilla", "lana", "trigo", "piedra"] as const;
const EMOJIS: Record<string, string> = {
  madera: "🪵", arcilla: "🧱", lana: "🐑", trigo: "🌾", piedra: "🪨",
};

declare global {
  interface Window {
    solana?: {
      isPhantom?: boolean;
      connect(): Promise<{ publicKey: PublicKey }>;
      disconnect(): Promise<void>;
      publicKey: PublicKey | null;
      signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
      signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>;
      on(ev: string, cb: () => void): void;
    };
    copiar(t: string): void;
    copiarMint(r: string): void;
  }
}
type Transaction = anchor.web3.Transaction;

// ------------------------------------------------------------------
// Estado
// ------------------------------------------------------------------
let program: anchor.Program | null = null;
let walletPk: PublicKey | null = null;
let partidaExiste = false;
let registrado = false;
const mints: Record<string, PublicKey> = {};
const bovedas: Record<string, PublicKey> = {};
const pda = (...seeds: string[]) =>
  PublicKey.findProgramAddressSync(
    seeds.map((s) => Buffer.from(s)),
    PROGRAM_ID
  )[0];
for (const r of RECURSOS) {
  mints[r] = pda("mint", r);
  bovedas[r] = pda("boveda", r);
}
const partida = pda("partida");

// ------------------------------------------------------------------
// UI helpers
// ------------------------------------------------------------------
const $ = (id: string) => document.getElementById(id)!;
function log(msg: string) {
  const el = $("log");
  if (el.textContent === "—") el.textContent = "";
  el.textContent += msg + "\n";
  el.scrollTop = el.scrollHeight;
}
window.copiar = (t: string) => {
  navigator.clipboard.writeText(t.trim());
  log(`📋 copiado: ${t.trim().slice(0, 20)}…`);
};
window.copiarMint = (r: string) => window.copiar(mints[r].toBase58());
$("programIdMint").textContent = PROGRAM_ID.toBase58();
const mintList = $("mints");
mintList.innerHTML = RECURSOS.map(
  (r) =>
    `<div class="fila"><span>${EMOJIS[r]} ${r}</span><span class="mint" onclick="copiarMint('${r}')">${mints[r].toBase58()}</span></div>`
).join("");

// ------------------------------------------------------------------
// Conexión con Phantom
// ------------------------------------------------------------------
async function conectar() {
  if (!window.solana?.isPhantom) {
    log("✗ Phantom no detectado. Abre esta página en un navegador con Phantom instalado.");
    return;
  }
  try {
    const resp = await window.solana.connect();
    walletPk = new PublicKey(resp.publicKey.toString());
    log(`✅ Phantom conectado: ${walletPk.toBase58().slice(0, 8)}…`);
  } catch (e: any) {
    log("✗ Conexión rechazada: " + (e.message || e));
    return;
  }

  try {
    // Adaptador de Phantom como Wallet de Anchor (firma las transacciones)
    const wallet = {
      publicKey: walletPk,
      signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) =>
        window.solana!.signTransaction(tx),
      signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) =>
        window.solana!.signAllTransactions(txs),
    };
    const provider = new anchor.AnchorProvider(
      new Connection(RPC_URL, "confirmed"),
      wallet as any,
      anchor.AnchorProvider.defaultOptions()
    );
    // anchor 0.31: new Program(idl, provider) — el programId sale del idl.address
    program = new anchor.Program(IDL, provider);

    $("btnConectar").style.display = "none";
    $("walletInfo").style.display = "block";
    $("walletPk").textContent = walletPk.toBase58();

    await Promise.all([refrescarSol(), verificarPartida(), refrescarMano()]);
  } catch (e: any) {
    log("✗ Error al inicializar: " + (e.message || e));
    console.error(e);
  }
  window.solana!.on("accountChanged", () => location.reload());
}

async function refrescarSol() {
  if (!walletPk) return;
  const bal = await program!.provider.connection.getBalance(walletPk);
  $("walletSol").textContent = `${(bal / LAMPORTS_PER_SOL).toFixed(3)} SOL`;
}

async function verificarPartida() {
  const el = $("partidaEstado");
  try {
    await program!.account.partida.fetch(partida);
    partidaExiste = true;
    el.className = "estado ok";
    el.textContent = "✅ Partida activa en devnet — la banca tiene las 19 cartas por recurso";
  } catch (e: any) {
    partidaExiste = false;
    el.className = "estado err";
    el.textContent = "✗ No pude leer la partida desde devnet (revisa conexión/red)";
    log("✗ partida: " + (e.message || e));
  }
  $("btnRegistrar").disabled = !partidaExiste;
}

// ------------------------------------------------------------------
// Jugador: registrar y leer mano
// ------------------------------------------------------------------
const atas = () => {
  const out: Record<string, PublicKey> = {};
  for (const r of RECURSOS) {
    out[r] = getAssociatedTokenAddressSync(
      mints[r], walletPk!, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID
    );
  }
  return out;
};

async function registrar() {
  if (!program || !partidaExiste) return;
  const a = atas();
  log("⏳ Firmando en Phantom: crear tus 5 cuentas de recursos…");
  try {
    const sig = await program.methods
      .registrarJugador()
      .accounts({
        partida,
        jugador: walletPk,
        mintMadera: mints.madera, mintArcilla: mints.arcilla, mintLana: mints.lana,
        mintTrigo: mints.trigo, mintPiedra: mints.piedra,
        ataMadera: a.madera, ataArcilla: a.arcilla, ataLana: a.lana,
        ataTrigo: a.trigo, ataPiedra: a.piedra,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .rpc();
    registrado = true;
    log(`✅ ¡Registrado! firma: ${sig}`);
    await refrescarMano();
    await refrescarSol();
  } catch (e: any) {
    log("✗ " + (e.message || e));
  }
}

async function refrescarMano() {
  if (!program || !walletPk) return;
  const a = atas();
  const conn = program.provider.connection;
  let total = 0;
  for (const r of RECURSOS) {
    let qty = 0;
    try {
      qty = Number((await getAccount(conn, a[r])).amount);
    } catch {
      qty = 0; // sin ATA = sin registrar
    }
    total += qty;
    const el = $(`q-${r}`);
    el.textContent = String(qty);
    el.parentElement!.parentElement!.classList.toggle("vacio", qty === 0);
  }
  $("btnRefrescar").disabled = false;
  if (total === 0 && !registrado) {
    log("Sin cartas todavía. Entra a la partida y pide recursos al host (dado).");
  }
}

// ------------------------------------------------------------------
// Eventos
// ------------------------------------------------------------------
$("btnConectar").addEventListener("click", conectar);
$("btnRegistrar").addEventListener("click", registrar);
$("btnRefrescar").addEventListener("click", refrescarMano);

log("Listo. Conecta tu Phantom para empezar.");
log("Ojo: deja Phantom configurado en la red DEVNET.");
