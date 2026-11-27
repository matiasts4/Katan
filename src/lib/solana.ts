import { AnchorProvider, Idl, Program } from "@coral-xyz/anchor";
import { WalletContextState } from "@solana/wallet-adapter-react";
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";
import katanIdl from "@/idl/katan.json";

export const PLACEHOLDER_PROGRAM_ID = "11111111111111111111111111111111";

export const DEFAULT_DEVNET_RPC =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";

export interface AnchorCompatibleWallet {
  publicKey: PublicKey;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction | VersionedTransaction>(
    txs: T[]
  ) => Promise<T[]>;
}

export function getProgramIdString(): string {
  const configured = process.env.NEXT_PUBLIC_PROGRAM_ID?.trim();
  return configured && configured.length > 0 ? configured : PLACEHOLDER_PROGRAM_ID;
}

export function isProgramConfigured(): boolean {
  const id = getProgramIdString();
  if (id === PLACEHOLDER_PROGRAM_ID) return false;
  try {
    new PublicKey(id);
    return true;
  } catch {
    return false;
  }
}

export function getProgramId(): PublicKey {
  try {
    return new PublicKey(getProgramIdString());
  } catch {
    return new PublicKey(PLACEHOLDER_PROGRAM_ID);
  }
}

export function toBn(value: BN | number): BN {
  return BN.isBN(value) ? value : new BN(Math.trunc(value));
}

export function solToLamports(sol: number): number {
  return Math.round(sol * LAMPORTS_PER_SOL);
}

export function lamportsToSol(lamports: number | BN): number {
  const numeric = BN.isBN(lamports) ? lamports.toNumber() : lamports;
  return Number((numeric / LAMPORTS_PER_SOL).toFixed(4));
}

export function deriveMatchPda(
  host: PublicKey,
  matchId: BN | number,
  programId: PublicKey = getProgramId()
): [PublicKey, number] {
  const matchIdBuffer = toBn(matchId).toArrayLike(Buffer, "le", 8);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("match"), host.toBuffer(), matchIdBuffer],
    programId
  );
}

export function deriveTradePda(
  matchAccount: PublicKey,
  tradeId: BN | number,
  programId: PublicKey = getProgramId()
): [PublicKey, number] {
  const tradeIdBuffer = toBn(tradeId).toArrayLike(Buffer, "le", 8);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("trade"), matchAccount.toBuffer(), tradeIdBuffer],
    programId
  );
}

export function getExplorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

export function getExplorerAddressUrl(address: string): string {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

export function toAnchorWallet(
  wallet: WalletContextState
): AnchorCompatibleWallet {
  if (
    !wallet.publicKey ||
    !wallet.signTransaction ||
    !wallet.signAllTransactions
  ) {
    throw new Error("Conecta tu billetera Phantom en Solana Devnet primero.");
  }
  return {
    publicKey: wallet.publicKey,
    signTransaction: wallet.signTransaction,
    signAllTransactions: wallet.signAllTransactions,
  };
}

export function getKatanProgram(
  connection: Connection,
  wallet: AnchorCompatibleWallet
): Program {
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  return new Program(katanIdl as unknown as Idl, getProgramId(), provider);
}

export async function createMatchOnChain(params: {
  connection: Connection;
  wallet: WalletContextState;
  matchId?: number;
  mode: 0 | 1;
  maxPlayers: number;
  stakeLamports: number;
}): Promise<{
  matchId: number;
  matchPda: string;
  signature: string;
  explorerUrl: string;
}> {
  if (!isProgramConfigured()) {
    throw new Error(
      "NEXT_PUBLIC_PROGRAM_ID aún apunta al ID de prueba. Despliega lib.rs en beta.solpg.io primero."
    );
  }
  const anchorWallet = toAnchorWallet(params.wallet);
  const program = getKatanProgram(params.connection, anchorWallet);
  const matchId = params.matchId ?? Math.floor(Date.now() / 1000);
  const [matchPda] = deriveMatchPda(anchorWallet.publicKey, matchId);

  const signature = await program.methods
    .createMatch(
      new BN(matchId),
      params.mode,
      params.maxPlayers,
      new BN(params.stakeLamports)
    )
    .accounts({
      host: anchorWallet.publicKey,
      matchAccount: matchPda,
      systemProgram: SystemProgram.programId,
    })
    .rpc();

  return {
    matchId,
    matchPda: matchPda.toBase58(),
    signature,
    explorerUrl: getExplorerTxUrl(signature),
  };
}

export async function joinMatchOnChain(params: {
  connection: Connection;
  wallet: WalletContextState;
  matchPda: string;
}): Promise<{ signature: string; explorerUrl: string }> {
  const anchorWallet = toAnchorWallet(params.wallet);
  const program = getKatanProgram(params.connection, anchorWallet);
  const matchKey = new PublicKey(params.matchPda);

  const signature = await program.methods
    .joinMatch()
    .accounts({
      player: anchorWallet.publicKey,
      matchAccount: matchKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc();

  return { signature, explorerUrl: getExplorerTxUrl(signature) };
}

export async function fetchMatchEscrow(
  connection: Connection,
  wallet: WalletContextState,
  matchPda: string
): Promise<Record<string, unknown> | null> {
  try {
    const anchorWallet = toAnchorWallet(wallet);
    const program = getKatanProgram(connection, anchorWallet);
    const data = await program.account.matchEscrow.fetch(new PublicKey(matchPda));
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function createTradeOnChain(params: {
  connection: Connection;
  wallet: WalletContextState;
  matchPda: string;
  giveResource: number;
  giveAmount: number;
  wantResource: number;
  wantAmount: number;
}): Promise<{ tradePda: string; signature: string; explorerUrl: string }> {
  const anchorWallet = toAnchorWallet(params.wallet);
  const program = getKatanProgram(params.connection, anchorWallet);
  const matchKey = new PublicKey(params.matchPda);
  const matchAccount = (await program.account.matchEscrow.fetch(matchKey)) as {
    tradeCount: BN;
  };
  const [tradePda] = deriveTradePda(matchKey, matchAccount.tradeCount);

  const signature = await program.methods
    .createTrade(
      params.giveResource,
      params.giveAmount,
      params.wantResource,
      params.wantAmount
    )
    .accounts({
      proposer: anchorWallet.publicKey,
      matchAccount: matchKey,
      tradeOffer: tradePda,
      systemProgram: SystemProgram.programId,
    })
    .rpc();

  return {
    tradePda: tradePda.toBase58(),
    signature,
    explorerUrl: getExplorerTxUrl(signature),
  };
}

export async function acceptTradeOnChain(params: {
  connection: Connection;
  wallet: WalletContextState;
  matchPda: string;
  tradePda: string;
}): Promise<{ signature: string; explorerUrl: string }> {
  const anchorWallet = toAnchorWallet(params.wallet);
  const program = getKatanProgram(params.connection, anchorWallet);

  const signature = await program.methods
    .acceptTrade()
    .accounts({
      counterparty: anchorWallet.publicKey,
      matchAccount: new PublicKey(params.matchPda),
      tradeOffer: new PublicKey(params.tradePda),
    })
    .rpc();

  return { signature, explorerUrl: getExplorerTxUrl(signature) };
}

export async function finishMatchOnChain(params: {
  connection: Connection;
  wallet: WalletContextState;
  matchPda: string;
  winnerPubkey: string;
  finalBoardHash: Uint8Array | number[];
}): Promise<{ signature: string; explorerUrl: string }> {
  const anchorWallet = toAnchorWallet(params.wallet);
  const program = getKatanProgram(params.connection, anchorWallet);
  const winnerKey = new PublicKey(params.winnerPubkey);
  const hashBytes = Array.from(params.finalBoardHash);

  const signature = await program.methods
    .finishMatch(winnerKey, hashBytes)
    .accounts({
      host: anchorWallet.publicKey,
      matchAccount: new PublicKey(params.matchPda),
      winnerAccount: winnerKey,
    })
    .rpc();

  return { signature, explorerUrl: getExplorerTxUrl(signature) };
}

export async function cancelMatchOnChain(params: {
  connection: Connection;
  wallet: WalletContextState;
  matchPda: string;
}): Promise<{ signature: string; explorerUrl: string }> {
  const anchorWallet = toAnchorWallet(params.wallet);
  const program = getKatanProgram(params.connection, anchorWallet);

  const signature = await program.methods
    .cancelMatch()
    .accounts({
      host: anchorWallet.publicKey,
      matchAccount: new PublicKey(params.matchPda),
    })
    .rpc();

  return { signature, explorerUrl: getExplorerTxUrl(signature) };
}

const ANCHOR_ERROR_MAP: Array<[string, string]> = [
  ["Unauthorized", "Tu billetera no está autorizada para esta acción en la partida."],
  ["InvalidMode", "El modo de juego debe ser Rápido (0) o Clásico (1)."],
  ["InvalidMaxPlayers", "La partida admite entre 1 y 4 jugadores."],
  ["InvalidStake", "La apuesta de la partida debe ser mayor a 0 SOL."],
  ["MatchNotOpen", "La partida ya no está abierta para unirse o cancelarse."],
  ["MatchNotActive", "La partida no está activa en este momento."],
  ["MatchFull", "La partida ya alcanzó su capacidad máxima de jugadores."],
  ["AlreadyJoined", "Esta billetera ya forma parte de la partida."],
  ["InvalidWinner", "La billetera ganadora debe corresponder a un jugador activo."],
  ["InvalidResource", "El recurso indicado no es válido."],
  ["InvalidAmount", "Las cantidades del trueque deben ser mayores a cero."],
  ["TradeNotOpen", "Esta oferta de trueque ya fue cerrada o aceptada."],
  ["MathOverflow", "Error aritmético o saldo mínimo de renta insuficiente en el contrato."],
];

export function translateKatanSolanaError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();

  if (lower.includes("user rejected") || lower.includes("cancelled")) {
    return "Cancelaste la firma en Phantom. No se envió ninguna transacción.";
  }
  if (lower.includes("insufficient lamports") || lower.includes("0x1")) {
    return "Saldo insuficiente en Solana Devnet. Solicita SOL de prueba en faucet.solana.com.";
  }
  for (const [code, spanish] of ANCHOR_ERROR_MAP) {
    if (raw.includes(code)) {
      return spanish;
    }
  }
  return raw || "Error desconocido al comunicarse con Solana Devnet.";
}
