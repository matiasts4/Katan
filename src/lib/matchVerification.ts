/**
 * Server-side verification of finished matches (security audit A-01).
 *
 * The leaderboard must reflect what the `katan` program settled on-chain, not
 * what a client claims: anyone can call /api/rooms, so winner, participants
 * and pot are read from the `MatchEscrow` account instead of the request body.
 */
import { BorshAccountsCoder, type Idl } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import katanIdl from "@/idl/katan.json";
import { DEFAULT_DEVNET_RPC, getProgramId, isProgramConfigured } from "@/lib/solana";

/** `MatchEscrow.status` once `finish_match` settled the pot. */
export const MATCH_STATUS_FINISHED = 2;

export interface MatchEscrowSnapshot {
  host: string;
  winner: string;
  /** Only the joined players: `players[0..player_count]`. */
  players: string[];
  playerCount: number;
  stakeLamports: number;
  status: number;
}

export type LoadMatchEscrowResult =
  | { ok: true; escrow: MatchEscrowSnapshot }
  | {
      ok: false;
      reason:
        | "program_not_configured"
        | "invalid_address"
        | "not_found"
        | "wrong_owner"
        | "invalid_data"
        | "rpc_error";
    };

export type FinishedEscrowCheck =
  | { ok: true }
  | { ok: false; reason: "not_finished" | "host_mismatch" };

const accountsCoder = new BorshAccountsCoder(katanIdl as Idl);

interface DecodedMatchEscrow {
  host: PublicKey;
  winner: PublicKey;
  players: PublicKey[];
  playerCount: number;
  stakeLamports: { toString(): string };
  status: number;
}

/** Decodes raw account bytes; throws when they are not a `MatchEscrow`. */
export function decodeMatchEscrowAccount(data: Buffer): MatchEscrowSnapshot {
  const decoded = accountsCoder.decode<DecodedMatchEscrow>("MatchEscrow", data);
  const playerCount = Math.min(decoded.playerCount, decoded.players.length);
  return {
    host: decoded.host.toBase58(),
    winner: decoded.winner.toBase58(),
    players: decoded.players.slice(0, playerCount).map((p) => p.toBase58()),
    playerCount,
    stakeLamports: Number(decoded.stakeLamports.toString()),
    status: decoded.status,
  };
}

export function checkFinishedEscrow(
  escrow: MatchEscrowSnapshot,
  roomHostWallet: string,
): FinishedEscrowCheck {
  if (escrow.status !== MATCH_STATUS_FINISHED) {
    return { ok: false, reason: "not_finished" };
  }
  if (escrow.host !== roomHostWallet) {
    return { ok: false, reason: "host_mismatch" };
  }
  return { ok: true };
}

/** Reads and decodes the escrow account, requiring the configured program as owner. */
export async function loadMatchEscrow(
  matchPda: string,
): Promise<LoadMatchEscrowResult> {
  if (!isProgramConfigured()) {
    return { ok: false, reason: "program_not_configured" };
  }

  let address: PublicKey;
  try {
    address = new PublicKey(matchPda);
  } catch {
    return { ok: false, reason: "invalid_address" };
  }

  let info: Awaited<ReturnType<Connection["getAccountInfo"]>>;
  try {
    const connection = new Connection(DEFAULT_DEVNET_RPC, "confirmed");
    info = await connection.getAccountInfo(address);
  } catch {
    return { ok: false, reason: "rpc_error" };
  }

  if (!info) {
    return { ok: false, reason: "not_found" };
  }
  if (!info.owner.equals(getProgramId())) {
    return { ok: false, reason: "wrong_owner" };
  }

  try {
    return { ok: true, escrow: decodeMatchEscrowAccount(info.data) };
  } catch {
    return { ok: false, reason: "invalid_data" };
  }
}
