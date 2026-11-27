import { Keypair } from "@solana/web3.js";
import BN from "bn.js";
import { describe, expect, it } from "vitest";
import katanIdl from "@/idl/katan.json";
import {
  deriveMatchPda,
  deriveTradePda,
  lamportsToSol,
  solToLamports,
  translateKatanSolanaError,
} from "@/lib/solana";

describe("Katan Anchor 0.29 Solana Client", () => {
  it("exposes all 6 instructions and both PDAs in the legacy Anchor 0.29 IDL", () => {
    const instructionNames = katanIdl.instructions.map((ix) => ix.name);
    expect(instructionNames).toEqual([
      "createMatch",
      "joinMatch",
      "createTrade",
      "acceptTrade",
      "finishMatch",
      "cancelMatch",
    ]);

    const accountNames = katanIdl.accounts.map((acc) => acc.name);
    expect(accountNames).toEqual(["MatchEscrow", "TradeOffer"]);
  });

  it("derives deterministic MatchEscrow and TradeOffer PDAs using LE u64 buffers", () => {
    const host = Keypair.generate().publicKey;
    const programId = Keypair.generate().publicKey;
    const matchId = new BN(42);

    const [matchA, bumpA] = deriveMatchPda(host, matchId, programId);
    const [matchB, bumpB] = deriveMatchPda(host, 42, programId);
    const [matchOther] = deriveMatchPda(host, 43, programId);

    expect(matchA.equals(matchB)).toBe(true);
    expect(bumpA).toBe(bumpB);
    expect(matchA.equals(matchOther)).toBe(false);

    const [trade0] = deriveTradePda(matchA, 0, programId);
    const [trade0Copy] = deriveTradePda(matchA, new BN(0), programId);
    const [trade1] = deriveTradePda(matchA, 1, programId);

    expect(trade0.equals(trade0Copy)).toBe(true);
    expect(trade0.equals(trade1)).toBe(false);
  });

  it("converts between SOL and lamports accurately", () => {
    expect(solToLamports(0.05)).toBe(50_000_000);
    expect(solToLamports(1)).toBe(1_000_000_000);
    expect(lamportsToSol(50_000_000)).toBe(0.05);
  });

  it("translates Anchor error codes and wallet rejections into clear Spanish messages", () => {
    expect(translateKatanSolanaError(new Error("AnchorError thrown: MatchFull (6006)"))).toContain(
      "capacidad máxima"
    );
    expect(translateKatanSolanaError(new Error("Error Code: AlreadyJoined"))).toContain(
      "ya forma parte"
    );
    expect(translateKatanSolanaError(new Error("InvalidWinner"))).toContain("ganador");
    expect(translateKatanSolanaError(new Error("TradeNotOpen"))).toContain("trueque");
    expect(translateKatanSolanaError(new Error("Unauthorized"))).toContain("autorizada");
    expect(translateKatanSolanaError(new Error("User rejected the request."))).toContain(
      "Cancelaste la firma"
    );
  });
});
