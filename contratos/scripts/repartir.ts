/**
 * Reparte cartas desde la banca a un jugador (producción del dado).
 * Solo lo firma la AUTORIDAD del juego (wallet host ~/.config/solana/id.json).
 *
 * USO:
 *   pnpm exec ts-node -P ./tsconfig.json scripts/repartir.ts <wallet_jugador> madera:3 arcilla:2
 *   pnpm exec ts-node -P ./tsconfig.json scripts/repartir.ts 7GHF... trigo:1   (una sola carta)
 */
import * as anchor from "@coral-xyz/anchor";
import { Keypair, PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, getAccount } from "@solana/spl-token";
import { readFileSync } from "fs";
import * as path from "path";

const RECURSOS = ["madera", "arcilla", "lana", "trigo", "piedra"] as const;
type Recurso = (typeof RECURSOS)[number];

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error("USO: repartir.ts <wallet_jugador> <recurso:cantidad> [recurso:cantidad ...]");
  process.exit(1);
}
const jugador = new PublicKey(args[0]);
const pedidos: Array<[Recurso, number]> = args.slice(1).map((a) => {
  const [r, n] = a.split(":");
  if (!RECURSOS.includes(r as Recurso)) throw new Error(`recurso inválido: ${r}`);
  return [r as Recurso, Number(n)] as [Recurso, number];
});

const idl = JSON.parse(
  readFileSync(path.join(__dirname, "..", "target", "idl", "catan_game.json"), "utf8")
);
const programId = new PublicKey(idl.address);
const payer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(`${process.env.HOME}/.config/solana/id.json`, "utf8")))
);
const provider = new anchor.AnchorProvider(
  new anchor.web3.Connection("https://api.devnet.solana.com", "confirmed"),
  new anchor.Wallet(payer),
  anchor.AnchorProvider.defaultOptions()
);
const program: any = new anchor.Program(idl, provider);

const pda = (...seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];
const partida = pda(Buffer.from("partida"));

async function main() {
  console.log(`Repartiendo a ${jugador.toBase58()} desde la banca:\n`);
  for (const [r, n] of pedidos) {
    const mint = pda(Buffer.from("mint"), Buffer.from(r));
    const boveda = pda(Buffer.from("boveda"), Buffer.from(r));
    const ata = getAssociatedTokenAddressSync(mint, jugador, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
    const sig = await program.methods
      .repartir(new anchor.BN(n))
      .accounts({ partida, autoridad: payer.publicKey, jugador, mint, boveda, jugadorAta: ata, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([payer])
      .rpc();
    const stock = (await getAccount(provider.connection, boveda)).amount;
    const mano = (await getAccount(provider.connection, ata)).amount;
    console.log(`  ${r.padEnd(8)} +${n}  → mano: ${mano} | banca: ${stock} | ${sig.slice(0, 12)}…`);
  }
  console.log("\n✅ Cartas repartidas (recarga la web para verlas).");
}

main().catch((e) => { console.error("✗", e.message || e); process.exit(1); });
