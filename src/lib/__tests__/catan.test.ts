import crypto from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import BN from "bn.js";
import { describe, expect, it, vi } from "vitest";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  ataFor,
  bovedaPda,
  BUILDING_COSTS,
  ensureRegisteredOnChain,
  getCatanProgram,
  hasEnoughOnChainBalance,
  mintPda,
  partidaPda,
  repartirBatchOnChain,
  TOKEN_PROGRAM_ID,
  type CatanWallet,
} from "@/lib/catan";
import { createEmptyHand, type Resource } from "@/game/types";

function anchorDiscriminator(ixSnakeName: string): Uint8Array {
  return Uint8Array.from(
    crypto
      .createHash("sha256")
      .update(`global:${ixSnakeName}`)
      .digest()
      .subarray(0, 8)
  );
}

function createDummyWallet(pubkey = Keypair.generate().publicKey): CatanWallet {
  return {
    publicKey: pubkey,
    signTransaction: async <T>(tx: T) => tx,
    signAllTransactions: async <T>(txs: T[]) => txs,
  };
}

describe("Catan Game Anchor 0.29 Client & IDL", () => {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const jugador = Keypair.generate().publicKey;
  const program = getCatanProgram(connection, createDummyWallet(jugador));

  it("serializes registrarJugador with exact discriminator and 15 account flags", async () => {
    const tx = await (
      program.methods as unknown as {
        registrarJugador(): {
          accounts(a: Record<string, PublicKey>): { transaction(): Promise<{ instructions: Array<{ data: Buffer; keys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }> }> }> };
        };
      }
    )
      .registrarJugador()
      .accounts({
        partida: partidaPda(),
        jugador,
        mintMadera: mintPda("wood"),
        mintArcilla: mintPda("brick"),
        mintLana: mintPda("sheep"),
        mintTrigo: mintPda("wheat"),
        mintPiedra: mintPda("ore"),
        ataMadera: ataFor(jugador, "wood"),
        ataArcilla: ataFor(jugador, "brick"),
        ataLana: ataFor(jugador, "sheep"),
        ataTrigo: ataFor(jugador, "wheat"),
        ataPiedra: ataFor(jugador, "ore"),
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .transaction();

    const ix = tx.instructions[0];
    expect(Uint8Array.from(ix.data.subarray(0, 8))).toEqual(
      anchorDiscriminator("registrar_jugador")
    );
    expect(ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()).toBe(
      "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
    );
    expect(ix.keys[14].pubkey.toBase58()).toBe(
      "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
    );
    expect(ix.keys).toHaveLength(15);
    expect(ix.keys.map((k) => [k.isSigner, k.isWritable])).toEqual([
      [false, false], // partida
      [true, true],   // jugador
      [false, false], // mint_madera
      [false, false], // mint_arcilla
      [false, false], // mint_lana
      [false, false], // mint_trigo
      [false, false], // mint_piedra
      [false, true],  // ata_madera
      [false, true],  // ata_arcilla
      [false, true],  // ata_lana
      [false, true],  // ata_trigo
      [false, true],  // ata_piedra
      [false, false], // system_program
      [false, false], // token_program
      [false, false], // associated_token_program
    ]);
  });

  it("serializes repartir with u64 argument, discriminator, and 7 account flags", async () => {
    const autoridad = Keypair.generate().publicKey;
    const tx = await (
      program.methods as unknown as {
        repartir(n: BN): {
          accounts(a: Record<string, PublicKey>): { transaction(): Promise<{ instructions: Array<{ data: Buffer; keys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }> }> }> };
        };
      }
    )
      .repartir(new BN(3))
      .accounts({
        partida: partidaPda(),
        autoridad,
        jugador,
        mint: mintPda("wheat"),
        boveda: bovedaPda("wheat"),
        jugadorAta: ataFor(jugador, "wheat"),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .transaction();

    const ix = tx.instructions[0];
    expect(Uint8Array.from(ix.data.subarray(0, 8))).toEqual(
      anchorDiscriminator("repartir")
    );
    expect(ix.data.readBigUInt64LE(8)).toBe(BigInt(3));
    expect(ix.keys).toHaveLength(7);
    expect(ix.keys.map((k) => [k.isSigner, k.isWritable])).toEqual([
      [false, false], // partida
      [true, true],   // autoridad
      [false, false], // jugador
      [false, false], // mint
      [false, true],  // boveda
      [false, true],  // jugador_ata
      [false, false], // token_program
    ]);
  });

  it("serializes construir for all 4 Edificio enum variants with 18 account flags", async () => {
    const variants: Array<[Record<string, unknown>, number]> = [
      [{ camino: {} }, 0],
      [{ aldea: {} }, 1],
      [{ ciudad: {} }, 2],
      [{ cartaDesarrollo: {} }, 3],
    ];

    for (const [variant, expectedEnumIndex] of variants) {
      const tx = await (
        program.methods as unknown as {
          construir(e: Record<string, unknown>): {
            accounts(a: Record<string, PublicKey>): { transaction(): Promise<{ instructions: Array<{ data: Buffer; keys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }> }> }> };
          };
        }
      )
        .construir(variant)
        .accounts({
          partida: partidaPda(),
          jugador,
          mintMadera: mintPda("wood"),
          mintArcilla: mintPda("brick"),
          mintLana: mintPda("sheep"),
          mintTrigo: mintPda("wheat"),
          mintPiedra: mintPda("ore"),
          ataMadera: ataFor(jugador, "wood"),
          ataArcilla: ataFor(jugador, "brick"),
          ataLana: ataFor(jugador, "sheep"),
          ataTrigo: ataFor(jugador, "wheat"),
          ataPiedra: ataFor(jugador, "ore"),
          bovedaMadera: bovedaPda("wood"),
          bovedaArcilla: bovedaPda("brick"),
          bovedaLana: bovedaPda("sheep"),
          bovedaTrigo: bovedaPda("wheat"),
          bovedaPiedra: bovedaPda("ore"),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .transaction();

      const ix = tx.instructions[0];
      expect(Uint8Array.from(ix.data.subarray(0, 8))).toEqual(
        anchorDiscriminator("construir")
      );
      expect(ix.data[8]).toBe(expectedEnumIndex);
      expect(ix.keys).toHaveLength(18);
      expect(ix.keys.map((k) => [k.isSigner, k.isWritable])).toEqual([
        [false, false], // partida
        [true, true],   // jugador
        [false, false], // mint_madera
        [false, false], // mint_arcilla
        [false, false], // mint_lana
        [false, false], // mint_trigo
        [false, false], // mint_piedra
        [false, true],  // ata_madera
        [false, true],  // ata_arcilla
        [false, true],  // ata_lana
        [false, true],  // ata_trigo
        [false, true],  // ata_piedra
        [false, true],  // boveda_madera
        [false, true],  // boveda_arcilla
        [false, true],  // boveda_lana
        [false, true],  // boveda_trigo
        [false, true],  // boveda_piedra
        [false, false], // token_program
      ]);
    }
  });

  it("serializes comerciarBanco with Recurso variants (madera -> piedra) and 9 account flags", async () => {
    const entrega: Resource = "wood";
    const recibe: Resource = "ore";

    const tx = await (
      program.methods as unknown as {
        comerciarBanco(e: Record<string, unknown>, r: Record<string, unknown>): {
          accounts(a: Record<string, PublicKey>): { transaction(): Promise<{ instructions: Array<{ data: Buffer; keys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }> }> }> };
        };
      }
    )
      .comerciarBanco({ madera: {} }, { piedra: {} })
      .accounts({
        partida: partidaPda(),
        jugador,
        mintEntrega: mintPda(entrega),
        mintRecibe: mintPda(recibe),
        ataEntrega: ataFor(jugador, entrega),
        ataRecibe: ataFor(jugador, recibe),
        bovedaEntrega: bovedaPda(entrega),
        bovedaRecibe: bovedaPda(recibe),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .transaction();

    const ix = tx.instructions[0];
    expect(Uint8Array.from(ix.data.subarray(0, 8))).toEqual(
      anchorDiscriminator("comerciar_banco")
    );
    expect(ix.data[8]).toBe(0); // Madera
    expect(ix.data[9]).toBe(4); // Piedra
    expect(ix.keys).toHaveLength(9);
    expect(ix.keys.map((k) => [k.isSigner, k.isWritable])).toEqual([
      [false, false], // partida
      [true, true],   // jugador
      [false, false], // mint_entrega
      [false, false], // mint_recibe
      [false, true],  // ata_entrega
      [false, true],  // ata_recibe
      [false, true],  // boveda_entrega
      [false, true],  // boveda_recibe
      [false, false], // token_program
    ]);
  });

  it("ensureRegisteredOnChain skips signing when all 5 ATAs exist and re-throws real errors otherwise", async () => {
    const signMock = vi.fn(async () => {
      throw new Error("User rejected transaction");
    });
    const fakeAccount = {
      data: Buffer.alloc(0),
      executable: false,
      lamports: 1,
      owner: TOKEN_PROGRAM_ID,
    };

    const initializedConn = {
      getMultipleAccountsInfo: vi.fn(async () => Array(5).fill(fakeAccount)),
    } as unknown as Connection;

    const walletWithMock = {
      publicKey: jugador,
      signTransaction: signMock,
      signAllTransactions: vi.fn(async <T>(txs: T[]) => txs),
    } as unknown as Parameters<typeof ensureRegisteredOnChain>[1];

    await expect(
      ensureRegisteredOnChain(initializedConn, walletWithMock)
    ).resolves.toBe(true);
    expect(signMock).not.toHaveBeenCalled();

    const uninitializedConn = {
      getMultipleAccountsInfo: vi.fn(async () => Array(5).fill(null)),
      getLatestBlockhash: vi.fn(async () => {
        throw new Error("RPC network error");
      }),
    } as unknown as Connection;

    await expect(
      ensureRegisteredOnChain(uninitializedConn, walletWithMock)
    ).rejects.toThrow("RPC network error");
  });

  it("checks SPL token balance against building costs before opening Phantom", () => {
    const partialHand = { ...createEmptyHand(), wood: 1, brick: 1, sheep: 1 };
    expect(hasEnoughOnChainBalance(partialHand, BUILDING_COSTS.road)).toBe(true);
    expect(hasEnoughOnChainBalance(partialHand, BUILDING_COSTS.settlement)).toBe(false);

    const cityHand = { ...createEmptyHand(), wheat: 2, ore: 3 };
    expect(hasEnoughOnChainBalance(cityHand, BUILDING_COSTS.city)).toBe(true);
    expect(hasEnoughOnChainBalance(cityHand, { wheat: 4 })).toBe(false);
  });

  it("repartirBatchOnChain skips wallets without ATAs without opening Phantom", async () => {
    const signTxMock = vi.fn(async <T>(tx: T) => tx);
    const connWithoutAtas = {
      getMultipleAccountsInfo: vi.fn(async () => [null, null]),
    } as unknown as Connection;

    const authorityWallet = {
      publicKey: Keypair.generate().publicKey,
      signTransaction: signTxMock,
      signAllTransactions: vi.fn(async <T>(txs: T[]) => txs),
    } as unknown as Parameters<typeof repartirBatchOnChain>[1];

    const sig = await repartirBatchOnChain(connWithoutAtas, authorityWallet, [
      { jugador, resource: "wood", amount: 1 },
      { jugador, resource: "brick", amount: 0 },
    ]);

    expect(sig).toBeNull();
    expect(signTxMock).not.toHaveBeenCalled();
  });
});
