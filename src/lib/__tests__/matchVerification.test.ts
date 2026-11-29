import { BorshAccountsCoder, type Idl } from "@coral-xyz/anchor";
import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { describe, expect, it } from "vitest";
import katanIdl from "@/idl/katan.json";
import {
  checkFinishedEscrow,
  decodeMatchEscrowAccount,
  type MatchEscrowSnapshot,
} from "@/lib/matchVerification";

async function encodeEscrow(fields: {
  host: PublicKey;
  players: PublicKey[];
  playerCount: number;
  stakeLamports: number;
  status: number;
  winner: PublicKey;
}): Promise<Buffer> {
  const coder = new BorshAccountsCoder(katanIdl as Idl);
  const players = [...fields.players];
  while (players.length < 4) players.push(PublicKey.default);
  return coder.encode("MatchEscrow", {
    host: fields.host,
    matchId: new BN(7),
    mode: 0,
    maxPlayers: fields.playerCount,
    playerCount: fields.playerCount,
    players,
    stakeLamports: new BN(fields.stakeLamports),
    potLamports: new BN(0),
    status: fields.status,
    winner: fields.winner,
    finalBoardHash: new Array(32).fill(1),
    tradeCount: new BN(0),
    createdAt: new BN(1),
    finishedAt: new BN(2),
    bump: 255,
  });
}

describe("matchVerification (S3)", () => {
  it("decodes a MatchEscrow account into a snapshot with only the joined players", async () => {
    const host = Keypair.generate().publicKey;
    const guest = Keypair.generate().publicKey;
    const data = await encodeEscrow({
      host,
      players: [host, guest],
      playerCount: 2,
      stakeLamports: 50_000_000,
      status: 2,
      winner: guest,
    });

    const snapshot = decodeMatchEscrowAccount(data);
    expect(snapshot).toEqual({
      host: host.toBase58(),
      winner: guest.toBase58(),
      players: [host.toBase58(), guest.toBase58()],
      playerCount: 2,
      stakeLamports: 50_000_000,
      status: 2,
    });
  });

  it("rejects bytes that are not a MatchEscrow account", () => {
    expect(() => decodeMatchEscrowAccount(Buffer.alloc(285))).toThrow();
  });

  it("accepts only finished escrows hosted by the room host", () => {
    const base: MatchEscrowSnapshot = {
      host: "HostWallet",
      winner: "GuestWallet",
      players: ["HostWallet", "GuestWallet"],
      playerCount: 2,
      stakeLamports: 1,
      status: 2,
    };
    expect(checkFinishedEscrow(base, "HostWallet")).toEqual({ ok: true });
    expect(checkFinishedEscrow({ ...base, status: 1 }, "HostWallet")).toEqual({
      ok: false,
      reason: "not_finished",
    });
    expect(checkFinishedEscrow(base, "SomeoneElse")).toEqual({
      ok: false,
      reason: "host_mismatch",
    });
  });
});
