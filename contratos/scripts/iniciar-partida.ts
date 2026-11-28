/**
 * Inicia la partida de Catán on-chain (crea partida + 5 mints + bóvedas,
 * acuña 19 cartas por recurso). Solo se corre UNA VEZ por deployment.
 *
 * USO:
 *   pnpm exec ts-node -P ./tsconfig.json scripts/iniciar-partida.ts             (devnet)
 *   pnpm exec ts-node -P ./tsconfig.json scripts/iniciar-partida.ts --localnet  (validator local)
 *
 * La wallet que lo firma (~/.config/solana/id.json) queda como AUTORIDAD
 * del juego: es quien reparte (dado) y valida robos.
 */
import * as anchor from "@coral-xyz/anchor";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  getAccount,
} from "@solana/spl-token";
import { readFileSync } from "fs";
import * as path from "path";

const localnet = process.argv.includes("--localnet");
const rpcUrl = localnet ? "http://localhost:8899" : "https://api.devnet.solana.com";
const red = localnet ? "LOCALNET" : "DEVNET";

const idl = JSON.parse(
  readFileSync(path.join(__dirname, "..", "target", "idl", "catan_game.json"), "utf8")
);
const programId = new PublicKey(idl.address);

const keypairFile = process.env.ANCHOR_WALLET || `${process.env.HOME}/.config/solana/id.json`;
const payer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(keypairFile, "utf8")))
);

const provider = new anchor.AnchorProvider(
  new anchor.web3.Connection(rpcUrl, "confirmed"),
  new anchor.Wallet(payer),
  anchor.AnchorProvider.defaultOptions()
);
// IDL crudo (sin tipos generados): se usa como any
// eslint-disable-next-line
const program: any = new anchor.Program(idl, provider);

const RECURSOS = ["madera", "arcilla", "lana", "trigo", "piedra"] as const;
const pda = (...seeds: Buffer[]) =>
  PublicKey.findProgramAddressSync(seeds, programId)[0];

async function main() {
  const partida = pda(Buffer.from("partida"));

  // ¿ya existe?
  try {
    await program.account.partida.fetch(partida);
    console.log(`La partida ya existe en ${red}:`);
    console.log("  partida :", partida.toBase58());
    return;
  } catch {
    // no existe, seguimos
  }

  const mints = RECURSOS.map((r) => pda(Buffer.from("mint"), Buffer.from(r)));
  const bovedas = RECURSOS.map((r) => pda(Buffer.from("boveda"), Buffer.from(r)));

  const balanceLamports = await provider.connection.getBalance(payer.publicKey);
  console.log(`Red: ${red}  |  Wallet: ${payer.publicKey.toBase58()}`);
  console.log(`Balance: ${balanceLamports / 1e9} SOL`);
  if (balanceLamports < 0.05 * 1e9) {
    throw new Error(
      `Necesitas ~0.02 SOL para iniciar la partida (tienes ${balanceLamports / 1e9}). ` +
        (localnet ? "Corre: solana airdrop 2 --url localhost" : "Pide SOL de prueba en el faucet de devnet.")
    );
  }

  console.log("\nIniciando partida (acuña 19 cartas por recurso)...");
  const sig = await program.methods
    .iniciarPartida()
    .accounts({
      partida,
      mintMadera: mints[0],
      mintArcilla: mints[1],
      mintLana: mints[2],
      mintTrigo: mints[3],
      mintPiedra: mints[4],
      bovedaMadera: bovedas[0],
      bovedaArcilla: bovedas[1],
      bovedaLana: bovedas[2],
      bovedaTrigo: bovedas[3],
      bovedaPiedra: bovedas[4],
      autoridad: payer.publicKey,
      systemProgram: anchor.web3.SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([payer])
    .rpc();

  const estado = await program.account.partida.fetch(partida);
  console.log("\n✅ PARTIDA INICIADA");
  console.log("  firma   :", sig);
  console.log("  partida :", partida.toBase58());
  console.log("  autoridad (host del juego):", estado.authority.toBase58());
  console.log("\nMINTS de los recursos (agrégalos en Phantom para ver las cartas):");
  for (const [i, r] of RECURSOS.entries()) {
    const mintsPk = estado.mints as PublicKey[];
    const stock = (await getAccount(provider.connection, bovedas[i])).amount;
    console.log(`  ${r.padEnd(8)}: ${mintsPk[i].toBase58()}  (banca: ${stock})`);
  }
  console.log("\nWeb de prueba:  pnpm run web   →  http://localhost:5173");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\n✗ Error:", e.message || e);
    process.exit(1);
  });
