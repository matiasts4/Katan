/**
 * catan.ts — Integración de los recursos de Katan con el contrato
 * `catan_game` (SPL tokens en la wallet de cada jugador, devnet).
 *
 * Mapa de recursos (mismo orden que RESOURCE_TO_ANCHOR_INDEX):
 *   wood→madera(0) brick→arcilla(1) sheep→lana(2) wheat→trigo(3) ore→piedra(4)
 *
 * La partida on-chain es única por programa (PDA ["partida"]) y su
 * `authority` firma `repartir` (producción del dado). Los jugadores firman
 * sus propias construcciones y comercios desde Phantom.
 */
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { WalletContextState } from "@solana/wallet-adapter-react";
import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { Buffer } from "buffer";
import BN from "bn.js";
import catanIdl from "@/idl/catan_game.json";
import { ALL_RESOURCES, type Resource, type ResourceHand } from "@/game/types";

// ---------------------------------------------------------------------------
// Constantes y PDAs
// ---------------------------------------------------------------------------

export const CATAN_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_CATAN_PROGRAM_ID ||
    "7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK"
);

export const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
);

export const BUILDING_COSTS: Record<
  "road" | "settlement" | "city" | "dev_card",
  Partial<ResourceHand>
> = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev_card: { sheep: 1, wheat: 1, ore: 1 },
};

/** Checks whether the wallet's real SPL token hand covers an on-chain action cost. */
export function hasEnoughOnChainBalance(
  hand: ResourceHand,
  cost: Partial<ResourceHand>
): boolean {
  return ALL_RESOURCES.every((r) => (hand[r] ?? 0) >= (cost[r] ?? 0));
}

export const RESOURCE_TO_MINT_SEED: Record<Resource, string> = {
  wood: "madera",
  brick: "arcilla",
  sheep: "lana",
  wheat: "trigo",
  ore: "piedra",
};

const catanPda = (...seeds: string[]): PublicKey =>
  PublicKey.findProgramAddressSync(
    seeds.map((s) => Buffer.from(s)),
    CATAN_PROGRAM_ID
  )[0];

export const partidaPda = () => catanPda("partida");
export const mintPda = (resource: Resource) =>
  catanPda("mint", RESOURCE_TO_MINT_SEED[resource]);
export const bovedaPda = (resource: Resource) =>
  catanPda("boveda", RESOURCE_TO_MINT_SEED[resource]);

/** ATA estándar del jugador para el mint de un recurso. */
export function ataFor(wallet: PublicKey, resource: Resource): PublicKey {
  return PublicKey.findProgramAddressSync(
    [
      wallet.toBuffer(),
      TOKEN_PROGRAM_ID.toBuffer(),
      mintPda(resource).toBuffer(),
    ],
    ASSOCIATED_TOKEN_PROGRAM_ID
  )[0];
}

// ---------------------------------------------------------------------------
// Provider / programa
// ---------------------------------------------------------------------------

export interface CatanWallet {
  publicKey: PublicKey;
  signTransaction: <T>(tx: T) => Promise<T>;
  signAllTransactions: <T>(txs: T[]) => Promise<T[]>;
}

export function toCatanWallet(wallet: WalletContextState): CatanWallet {
  if (!wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) {
    throw new Error("Conecta tu billetera Phantom en Solana Devnet primero.");
  }
  return {
    publicKey: wallet.publicKey,
    signTransaction: wallet.signTransaction as never,
    signAllTransactions: wallet.signAllTransactions as never,
  };
}

export function getCatanProgram(
  connection: Connection,
  wallet: CatanWallet
): Program {
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  return new Program(
    catanIdl as never,
    CATAN_PROGRAM_ID,
    provider
  ) as unknown as Program;
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export interface PartidaInfo {
  authority: string;
  mints: string[];
}

/** Info de la partida on-chain (null si no existe). */
export async function fetchCatanPartida(
  connection: Connection
): Promise<PartidaInfo | null> {
  try {
    const provider = new AnchorProvider(
      connection,
      // provider de solo-lectura
      {
        publicKey: PublicKey.default,
        signTransaction: async (t: unknown) => t,
        signAllTransactions: async (t: unknown) => t,
      } as never,
      { commitment: "confirmed" }
    );
    const program = new Program(catanIdl as never, CATAN_PROGRAM_ID, provider) as never as {
      account: { partida: { fetch(pk: PublicKey): Promise<Record<string, unknown>> } };
    };
    const data = await program.account.partida.fetch(partidaPda());
    const mints = (data.mints as PublicKey[]) ?? [];
    return {
      authority: String(data.authority),
      mints: mints.map((m) => m.toBase58()),
    };
  } catch (err) {
    // Error visible en consola del navegador para diagnóstico
    console.error("[catan] fetchCatanPartida falló:", err);
    return null;
  }
}

/** Mano on-chain del jugador: tokens SPL reales en su wallet. */
export async function readOnChainHand(
  connection: Connection,
  wallet: PublicKey
): Promise<ResourceHand> {
  const hand: ResourceHand = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  const resources: Resource[] = ["wood", "brick", "sheep", "wheat", "ore"];
  await Promise.all(
    resources.map(async (r) => {
      try {
        const info = await connection.getParsedAccountInfo(ataFor(wallet, r));
        const amount = (info.value?.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } })
          ?.parsed?.info?.tokenAmount?.amount;
        hand[r] = amount ? Number(amount) : 0;
      } catch {
        hand[r] = 0;
      }
    })
  );
  return hand;
}

// ---------------------------------------------------------------------------
// Instrucciones
// ---------------------------------------------------------------------------

/** Verifica si las 5 ATAs de recursos del jugador ya existen on-chain. */
export async function arePlayerAtasInitialized(
  connection: Connection,
  wallet: PublicKey
): Promise<boolean> {
  const ataAddresses = ALL_RESOURCES.map((r) => ataFor(wallet, r));
  const infos = await connection.getMultipleAccountsInfo(ataAddresses);
  return (
    infos.length === ALL_RESOURCES.length &&
    infos.every((info) => info !== null)
  );
}

/** Crea las 5 cuentas de recursos (ATAs) del jugador. Idempotente. */
export async function ensureRegisteredOnChain(
  connection: Connection,
  wallet: WalletContextState
): Promise<boolean> {
  const anchorWallet = toCatanWallet(wallet);
  if (await arePlayerAtasInitialized(connection, anchorWallet.publicKey)) {
    return true;
  }

  const program = getCatanProgram(connection, anchorWallet) as unknown as {
    methods: { registrarJugador(): { accounts(a: Record<string, PublicKey>): { rpc(): Promise<string> } } };
  };
  const accounts = {
    partida: partidaPda(),
    jugador: anchorWallet.publicKey,
    mintMadera: mintPda("wood"),
    mintArcilla: mintPda("brick"),
    mintLana: mintPda("sheep"),
    mintTrigo: mintPda("wheat"),
    mintPiedra: mintPda("ore"),
    ataMadera: ataFor(anchorWallet.publicKey, "wood"),
    ataArcilla: ataFor(anchorWallet.publicKey, "brick"),
    ataLana: ataFor(anchorWallet.publicKey, "sheep"),
    ataTrigo: ataFor(anchorWallet.publicKey, "wheat"),
    ataPiedra: ataFor(anchorWallet.publicKey, "ore"),
    systemProgram: SystemProgram.programId,
    tokenProgram: TOKEN_PROGRAM_ID,
    associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
  };
  try {
    await program.methods.registrarJugador().accounts(accounts).rpc();
    return true;
  } catch (err) {
    if (await arePlayerAtasInitialized(connection, anchorWallet.publicKey)) {
      return true;
    }
    throw err;
  }
}

/** La banca entrega `amount` cartas de un recurso a un jugador (firma la AUTORIDAD). */
export async function repartirOnChain(
  connection: Connection,
  wallet: WalletContextState, // debe ser la authority de la partida
  jugador: PublicKey,
  resource: Resource,
  amount: number
): Promise<string> {
  const anchorWallet = toCatanWallet(wallet);
  const program = getCatanProgram(connection, anchorWallet) as unknown as {
    methods: {
      repartir(n: BN): { accounts(a: Record<string, PublicKey>): { rpc(): Promise<string> } };
    };
  };
  return program.methods
    .repartir(new BN(amount))
    .accounts({
      partida: partidaPda(),
      autoridad: anchorWallet.publicKey,
      jugador,
      mint: mintPda(resource),
      boveda: bovedaPda(resource),
      jugadorAta: ataFor(jugador, resource),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
}

export interface RepartirTransfer {
  jugador: PublicKey;
  resource: Resource;
  amount: number;
}

/**
 * Bundles multiple resource distributions into a single Devnet transaction,
 * automatically skipping players whose ATAs do not exist yet.
 */
export async function repartirBatchOnChain(
  connection: Connection,
  wallet: WalletContextState,
  transfers: RepartirTransfer[]
): Promise<string | null> {
  const positiveTransfers = transfers.filter((t) => t.amount > 0);
  if (positiveTransfers.length === 0) return null;

  const uniqueAtaMap = new Map<string, PublicKey>();
  for (const t of positiveTransfers) {
    const ata = ataFor(t.jugador, t.resource);
    uniqueAtaMap.set(ata.toBase58(), ata);
  }
  const uniqueAtas = Array.from(uniqueAtaMap.values());
  const ataInfos = await connection.getMultipleAccountsInfo(uniqueAtas);
  const existingAtas = new Set<string>();
  uniqueAtas.forEach((ata, idx) => {
    if (ataInfos[idx] !== null) {
      existingAtas.add(ata.toBase58());
    }
  });

  const validTransfers = positiveTransfers.filter((t) =>
    existingAtas.has(ataFor(t.jugador, t.resource).toBase58())
  );
  if (validTransfers.length === 0) return null;

  const anchorWallet = toCatanWallet(wallet);
  const provider = new AnchorProvider(connection, anchorWallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const program = new Program(
    catanIdl as never,
    CATAN_PROGRAM_ID,
    provider
  ) as unknown as {
    methods: {
      repartir(n: BN): {
        accounts(a: Record<string, PublicKey>): {
          instruction(): Promise<TransactionInstruction>;
        };
      };
    };
  };

  const tx = new Transaction();
  for (const t of validTransfers) {
    const ix = await program.methods
      .repartir(new BN(t.amount))
      .accounts({
        partida: partidaPda(),
        autoridad: anchorWallet.publicKey,
        jugador: t.jugador,
        mint: mintPda(t.resource),
        boveda: bovedaPda(t.resource),
        jugadorAta: ataFor(t.jugador, t.resource),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    tx.add(ix);
  }

  return provider.sendAndConfirm(tx);
}

/** El jugador construye pagando tokens a la banca. */
export async function buildOnChain(
  connection: Connection,
  wallet: WalletContextState,
  edificio: "road" | "settlement" | "city" | "dev_card"
): Promise<string> {
  const anchorWallet = toCatanWallet(wallet);
  const program = getCatanProgram(connection, anchorWallet) as unknown as {
    methods: {
      construir(e: Record<string, unknown>): {
        accounts(a: Record<string, PublicKey>): { rpc(): Promise<string> };
      };
    };
  };
  const variant =
    edificio === "road"
      ? { camino: {} }
      : edificio === "settlement"
      ? { aldea: {} }
      : edificio === "city"
      ? { ciudad: {} }
      : { cartaDesarrollo: {} };
  return program.methods
    .construir(variant)
    .accounts({
      partida: partidaPda(),
      jugador: anchorWallet.publicKey,
      mintMadera: mintPda("wood"),
      mintArcilla: mintPda("brick"),
      mintLana: mintPda("sheep"),
      mintTrigo: mintPda("wheat"),
      mintPiedra: mintPda("ore"),
      ataMadera: ataFor(anchorWallet.publicKey, "wood"),
      ataArcilla: ataFor(anchorWallet.publicKey, "brick"),
      ataLana: ataFor(anchorWallet.publicKey, "sheep"),
      ataTrigo: ataFor(anchorWallet.publicKey, "wheat"),
      ataPiedra: ataFor(anchorWallet.publicKey, "ore"),
      bovedaMadera: bovedaPda("wood"),
      bovedaArcilla: bovedaPda("brick"),
      bovedaLana: bovedaPda("sheep"),
      bovedaTrigo: bovedaPda("wheat"),
      bovedaPiedra: bovedaPda("ore"),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
}

/** Comercio 4:1 con la banca. */
export async function tradeWithBank(
  connection: Connection,
  wallet: WalletContextState,
  entrega: Resource,
  recibe: Resource
): Promise<string> {
  const anchorWallet = toCatanWallet(wallet);
  const program = getCatanProgram(connection, anchorWallet) as unknown as {
    methods: {
      comerciarBanco(e: Record<string, unknown>, r: Record<string, unknown>): {
        accounts(a: Record<string, PublicKey>): { rpc(): Promise<string> };
      };
    };
  };
  const variant = (r: Resource) => ({
    [RESOURCE_TO_MINT_SEED[r]]: {},
  });
  return program.methods
    .comerciarBanco(variant(entrega), variant(recibe))
    .accounts({
      partida: partidaPda(),
      jugador: anchorWallet.publicKey,
      mintEntrega: mintPda(entrega),
      mintRecibe: mintPda(recibe),
      ataEntrega: ataFor(anchorWallet.publicKey, entrega),
      ataRecibe: ataFor(anchorWallet.publicKey, recibe),
      bovedaEntrega: bovedaPda(entrega),
      bovedaRecibe: bovedaPda(recibe),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
}

export function translateCatanError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();
  if (lower.includes("user rejected") || lower.includes("cancelled")) {
    return "Cancelaste la firma en Phantom.";
  }
  if (lower.includes("insufficient")) {
    return "Saldo insuficiente en Devnet (pide SOL de prueba en faucet.solana.com).";
  }
  if (raw.includes("MintInvalido")) {
    return "El mint indicado no pertenece a la partida on-chain.";
  }
  if (raw.includes("NoAutoridad")) {
    return "Solo la wallet autoridad (host) firma la producción de recursos.";
  }
  if (raw.includes("SinStockBanca")) {
    return "La banca no tiene cartas de ese recurso.";
  }
  return raw || "Error desconocido al interactuar con el contrato de recursos.";
}
