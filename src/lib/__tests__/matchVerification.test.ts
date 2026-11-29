import { BorshAccountsCoder, type Idl } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import katanIdl from "@/idl/katan.json";
import {
  checkFinishedEscrow,
  decodeMatchEscrowAccount,
  loadMatchEscrow,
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

describe("loadMatchEscrow against a simulated RPC (S3)", () => {
  const programId = Keypair.generate().publicKey;
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = { ...process.env };
    process.env.NEXT_PUBLIC_PROGRAM_ID = programId.toBase58();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    Object.assign(process.env, envSnapshot);
  });

  async function accountInfo(owner: PublicKey) {
    const host = Keypair.generate().publicKey;
    const guest = Keypair.generate().publicKey;
    return {
      host,
      guest,
      info: {
        owner,
        data: await encodeEscrow({
          host,
          players: [host, guest],
          playerCount: 2,
          stakeLamports: 10,
          status: 2,
          winner: guest,
        }),
        executable: false,
        lamports: 1,
        rentEpoch: 0,
      },
    };
  }

  it("returns the decoded escrow when the configured program owns the account", async () => {
    const { host, guest, info } = await accountInfo(programId);
    vi.spyOn(Connection.prototype, "getAccountInfo").mockResolvedValue(info);
    const result = await loadMatchEscrow(Keypair.generate().publicKey.toBase58());
    expect(result).toMatchObject({
      ok: true,
      escrow: { host: host.toBase58(), winner: guest.toBase58(), playerCount: 2 },
    });
  });

  it("rejects accounts owned by another program", async () => {
    const { info } = await accountInfo(Keypair.generate().publicKey);
    vi.spyOn(Connection.prototype, "getAccountInfo").mockResolvedValue(info);
    const result = await loadMatchEscrow(Keypair.generate().publicKey.toBase58());
    expect(result).toEqual({ ok: false, reason: "wrong_owner" });
  });

  it("maps missing accounts, bad addresses, RPC failures and garbage data", async () => {
    const spy = vi.spyOn(Connection.prototype, "getAccountInfo");
    const address = Keypair.generate().publicKey.toBase58();

    spy.mockResolvedValueOnce(null);
    expect(await loadMatchEscrow(address)).toEqual({ ok: false, reason: "not_found" });

    expect(await loadMatchEscrow("not-a-pubkey")).toEqual({
      ok: false,
      reason: "invalid_address",
    });

    spy.mockRejectedValueOnce(new Error("429 Too Many Requests"));
    expect(await loadMatchEscrow(address)).toEqual({ ok: false, reason: "rpc_error" });

    spy.mockResolvedValueOnce({
      owner: programId,
      data: Buffer.alloc(285),
      executable: false,
      lamports: 1,
      rentEpoch: 0,
    });
    expect(await loadMatchEscrow(address)).toEqual({ ok: false, reason: "invalid_data" });
  });

  it("reports an unconfigured program instead of querying the RPC", async () => {
    delete process.env.NEXT_PUBLIC_PROGRAM_ID;
    const spy = vi.spyOn(Connection.prototype, "getAccountInfo");
    expect(await loadMatchEscrow(Keypair.generate().publicKey.toBase58())).toEqual({
      ok: false,
      reason: "program_not_configured",
    });
    expect(spy).not.toHaveBeenCalled();
  });
});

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
