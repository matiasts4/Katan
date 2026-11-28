/**
 * catan-client.ts — Módulo para conectar la UI con el contrato de Catán
 * usando Phantom como wallet.
 *
 * USO (en la web de la hackathon):
 *   import { CatanClient } from "./catan-client";
 *   const catan = await CatanClient.conectar();
 *   await catan.registrarJugador();          // crea tus 5 cuentas de recursos
 *   await catan.construir("aldea");          // Phantom te pide firmar
 *   const mano = await catan.mano();         // { madera: 2, arcilla: 1, ... }
 *
 * IMPORTANTE: reemplaza PROGRAM_ID y (si cambias de cluster) RPC_URL
 * con los valores reales tras `anchor build` / `anchor deploy`.
 */
import * as anchor from "@coral-xyz/anchor";
import { CatanGame } from "../target/types/catan_game";
import {
  PublicKey,
  Connection,
  LAMPORTS_PER_SOL,
  Transaction,
  SystemProgram,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";

export const RECURSOS = ["madera", "arcilla", "lana", "trigo", "piedra"] as const;
export type Recurso = (typeof RECURSOS)[number];

export type Edificio = "camino" | "aldea" | "ciudad" | "carta";

// Program ID real (target/deploy/catan_game-keypair.json, sincronizado con anchor keys sync)
export const PROGRAM_ID = new PublicKey("7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK");
// Devnet (test tokens de la hackathon). Para demo local: "http://localhost:8899".
export const RPC_URL = "https://api.devnet.solana.com";

declare global {
  interface Window {
    solana?: { isPhantom?: boolean; connect(): Promise<{ publicKey: PublicKey }>; signTransaction(t: Transaction): Promise<Transaction>; signAllTransactions(ts: Transaction[]): Promise<Transaction[]>; disconnect(): Promise<void>; publicKey?: PublicKey | null; on(ev: string, cb: (...a: any[]) => void): void };
  }
}

export class CatanClient {
  program: Program<CatanGame>;
  wallet: PublicKey;

  // --- Direcciones deterministas (todas derivan de PROGRAM_ID) ---
  partida = this.pda("partida");
  mints: Record<Recurso, PublicKey>;
  bovedas: Record<Recurso, PublicKey>;
  atas: Record<Recurso, PublicKey>;

  private constructor(program: Program<CatanGame>, wallet: PublicKey) {
    this.program = program;
    this.wallet = wallet;
    const der = (kind: string, r: Recurso) => this.pda(kind, r);
    this.mints = Object.fromEntries(RECURSOS.map((r) => [r, der("mint", r)])) as any;
    this.bovedas = Object.fromEntries(RECURSOS.map((r) => [r, der("boveda", r)])) as any;
    this.atas = Object.fromEntries(
      RECURSOS.map((r) => [
        r,
        getAssociatedTokenAddressSync(
          this.mints[r],
          wallet,
          false,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID
        ),
      ])
    ) as any;
  }

  private pda(...seeds: string[]): PublicKey {
    return PublicKey.findProgramAddressSync(
      seeds.map((s) => Buffer.from(s)),
      PROGRAM_ID
    )[0];
  }

  /** Detecta Phantom, pide conexión y devuelve el cliente listo. */
  static async conectar(rpcUrl = RPC_URL): Promise<CatanClient> {
    if (typeof window === "undefined" || !window.solana?.isPhantom) {
      throw new Error("Phantom no está instalado — descárgalo en phantom.app");
    }
    const resp = await window.solana.connect();
    const walletPk = new PublicKey(resp.publicKey.toString());

    // Adaptador de Phantom para AnchorProvider (firma de transacciones).
    const wallet = {
      publicKey: walletPk,
      signTransaction: async (t: Transaction) => window.solana!.signTransaction(t),
      signAllTransactions: async (ts: Transaction[]) => window.solana!.signAllTransactions(ts),
    };
    const provider = new anchor.AnchorProvider(
      new Connection(rpcUrl, "confirmed"),
      wallet,
      anchor.AnchorProvider.defaultOptions()
    );
    const idl = await CatanClient.cargarIdl();
    const program = new anchor.Program(idl as any, PROGRAM_ID, provider);
    return new CatanClient(program, walletPk);
  }

  static async cargarIdl(): Promise<any> {
    // Alternativa A: import estático (recomendado, Vite/Next):
    //   import idl from "../target/idl/catan_game.json";
    // Alternativa B: fetch al desplegar el IDL on-chain:
    try {
      const idl = await anchor.Program.fetchIdl(
        PROGRAM_ID,
        new anchor.AnchorProvider(
          new Connection(RPC_URL, "confirmed"),
          { publicKey: PublicKey.default, signTransaction: async (t: any) => t, signAllTransactions: async (t: any[]) => t },
          anchor.AnchorProvider.defaultOptions()
        )
      );
      if (idl) return idl;
    } catch (_) { /* sin IDL on-chain */ }
    throw new Error("Copia target/idl/catan_game.json e impórtalo aquí (import idl from '../target/idl/catan_game.json')");
  }

  // ------------------------------------------------------------------
  // Lectura
  // ------------------------------------------------------------------

  /** Mano del jugador: cartas de cada recurso en SU wallet Phantom. */
  async mano(): Promise<Record<Recurso, number>> {
    const out: any = {};
    for (const r of RECURSOS) {
      try {
        out[r] = Number((await getAccount(this.program.provider.connection, this.atas[r])).amount);
      } catch {
        out[r] = 0; // ATA aún no creada (sin registrar)
      }
    }
    return out;
  }

  /** Stock de la banca (la UI lo usa para deshabilitar el 4:1). */
  async banca(): Promise<Record<Recurso, number>> {
    const out: any = {};
    for (const r of RECURSOS) {
      out[r] = Number((await getAccount(this.program.provider.connection, this.bovedas[r])).amount);
    }
    return out;
  }

  // ------------------------------------------------------------------
  // Instrucciones (todas abren la ventana de firma de Phantom)
  // ------------------------------------------------------------------

  /** Una sola vez por jugador: crea las 5 cuentas de recursos en su wallet. */
  async registrarJugador(): Promise<string> {
    return this.program.methods
      .registrarJugador()
      .accounts({
        partida: this.partida,
        jugador: this.wallet,
        mintMadera: this.mints.madera,
        mintArcilla: this.mints.arcilla,
        mintLana: this.mints.lana,
        mintTrigo: this.mints.trigo,
        mintPiedra: this.mints.piedra,
        ataMadera: this.atas.madera,
        ataArcilla: this.atas.arcilla,
        ataLana: this.atas.lana,
        ataTrigo: this.atas.trigo,
        ataPiedra: this.atas.piedra,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  /**
   * SOLO LA AUTORIDAD DEL JUEGO (host / backend del tablero):
   * reparte `cantidad` cartas de un recurso a un jugador (producción del dado).
   */
  async repartir(jugador: PublicKey, recurso: Recurso, cantidad: number): Promise<string> {
    return this.program.methods
      .repartir(new anchor.BN(cantidad))
      .accounts({
        partida: this.partida,
        autoridad: this.wallet,
        jugador,
        mint: this.mints[recurso],
        boveda: this.bovedas[recurso],
        jugadorAta: getAssociatedTokenAddressSync(
          this.mints[recurso],
          jugador,
          false,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID
        ),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  /** El jugador construye; Phantom cobra las cartas del costo. */
  async construir(edificio: Edificio): Promise<string> {
    const variant = {
      camino: { camino: {} },
      aldea: { aldea: {} },
      ciudad: { ciudad: {} },
      carta: { cartaDesarrollo: {} },
    }[edificio];
    return this.program.methods
      .construir(variant as any)
      .accounts({
        partida: this.partida,
        jugador: this.wallet,
        mintMadera: this.mints.madera,
        mintArcilla: this.mints.arcilla,
        mintLana: this.mints.lana,
        mintTrigo: this.mints.trigo,
        mintPiedra: this.mints.piedra,
        ataMadera: this.atas.madera,
        ataArcilla: this.atas.arcilla,
        ataLana: this.atas.lana,
        ataTrigo: this.atas.trigo,
        ataPiedra: this.atas.piedra,
        bovedaMadera: this.bovedas.madera,
        bovedaArcilla: this.bovedas.arcilla,
        bovedaLana: this.bovedas.lana,
        bovedaTrigo: this.bovedas.trigo,
        bovedaPiedra: this.bovedas.piedra,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  /** Comercio 4:1 con la banca: entrega 4 de `entrega`, recibe 1 de `recibe`. */
  async comerciarBanco(entrega: Recurso, recibe: Recurso): Promise<string> {
    const variant = (r: Recurso) => ({ [r]: {} }) as any;
    return this.program.methods
      .comerciarBanco(variant(entrega), variant(recibe))
      .accounts({
        partida: this.partida,
        jugador: this.wallet,
        mintEntrega: this.mints[entrega],
        mintRecibe: this.mints[recibe],
        ataEntrega: this.atas[entrega],
        ataRecibe: this.atas[recibe],
        bovedaEntrega: this.bovedas[entrega],
        bovedaRecibe: this.bovedas[recibe],
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  /** Robo del ladrón: la víctima firma la entrega de 1 carta. */
  async robarComoVictima(ladron: PublicKey, recurso: Recurso): Promise<string> {
    return this.program.methods
      .robar(({ [recurso]: {} }) as any)
      .accounts({
        partida: this.partida,
        autoridad: this.wallet, // ojo: aquí la wallet conectada debe ser la autoridad
        victima: this.wallet,
        ladron,
        mint: this.mints[recurso],
        victimaAta: this.atas[recurso],
        ladronAta: getAssociatedTokenAddressSync(
          this.mints[recurso],
          ladron,
          false,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID
        ),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  /** Escucha eventos del programa para actualizar el tablero en vivo. */
  escucharEventos(handlers: {
    partidaIniciada?: (e: any) => void;
    jugadorRegistrado?: (e: any) => void;
    recursosRepartidos?: (e: any) => void;
    construido?: (e: any) => void;
    comercioConBanca?: (e: any) => void;
    robo?: (e: any) => void;
  }) {
    this.program.addEventListener("PartidaIniciada", (e: any, slot: number) => {
      console.log("[catan] PartidaIniciada", e, "slot", slot);
      handlers.partidaIniciada?.(e);
    });
    this.program.addEventListener("JugadorRegistrado", (e: any) => handlers.jugadorRegistrado?.(e));
    this.program.addEventListener("RecursosRepartidos", (e: any) => handlers.recursosRepartidos?.(e));
    this.program.addEventListener("Construido", (e: any) => handlers.construido?.(e));
    this.program.addEventListener("ComercioConBanca", (e: any) => handlers.comercioConBanca?.(e));
    this.program.addEventListener("Robo", (e: any) => handlers.robo?.(e));
  }
}

/** Utilidad para el host: pide SOL de prueba (devnet faucet/airdrop). */
export async function airdrop(connection: Connection, wallet: PublicKey, sols = 2) {
  const sig = await connection.requestAirdrop(wallet, sols * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, "confirmed");
}
