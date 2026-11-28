/**
 * Tests del programa Catán on-chain (anchor test = validator local).
 * Flujo: iniciar partida -> registrar jugador -> repartir -> construir ->
 * comerciar con la banca -> robar.
 */
import * as anchor from "@coral-xyz/anchor";
import { Program, AnchorProvider, BN } from "@coral-xyz/anchor";
import { CatanGame } from "../target/types/catan_game";
import {
  PublicKey,
  Keypair,
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
const assert = require("assert");

const RECURSOS = ["madera", "arcilla", "lana", "trigo", "piedra"] as const;

describe("catan_game", () => {
  const provider = anchor.AnchorProvider.env() as AnchorProvider;
  anchor.setProvider(provider);
  const program = anchor.workspace.CatanGame as Program<CatanGame>;
  const connection = provider.connection;

  // Autoridad del juego = wallet del test (provider).
  const autoridad = (provider.wallet as anchor.Wallet).payer;
  // Jugador extra (víctima del robo / segundo jugador).
  const jugador = new Keypair();

  let partida: PublicKey;
  let mints: Record<string, PublicKey>;
  let bovedas: Record<string, PublicKey>;
  let atas: Record<string, PublicKey>;

  const pda = (...seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync(seeds, program.programId)[0];

  const balance = async (ta: PublicKey) =>
    (await getAccount(connection, ta)).amount;

  before(async () => {
    partida = pda(Buffer.from("partida"));
    mints = {};
    bovedas = {};
    atas = {};
    for (const r of RECURSOS) {
      mints[r] = pda(Buffer.from("mint"), Buffer.from(r));
      bovedas[r] = pda(Buffer.from("boveda"), Buffer.from(r));
      atas[r] = getAssociatedTokenAddressSync(
        mints[r],
        jugador.publicKey,
        false,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );
    }
    // SOL para el jugador (paga sus ATAs y fees).
    const topup = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: autoridad.publicKey,
        toPubkey: jugador.publicKey,
        lamports: 5 * LAMPORTS_PER_SOL,
      })
    );
    await provider.sendAndConfirm(topup, [autoridad]);
  });

  it("inicia la partida con 19 cartas por recurso en la banca", async () => {
    await program.methods
      .iniciarPartida()
      .accounts({
        partida,
        mintMadera: mints.madera,
        mintArcilla: mints.arcilla,
        mintLana: mints.lana,
        mintTrigo: mints.trigo,
        mintPiedra: mints.piedra,
        bovedaMadera: bovedas.madera,
        bovedaArcilla: bovedas.arcilla,
        bovedaLana: bovedas.lana,
        bovedaTrigo: bovedas.trigo,
        bovedaPiedra: bovedas.piedra,
        autoridad: autoridad.publicKey,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([autoridad])
      .rpc();

    const state = await program.account.partida.fetch(partida);
    assert.equal(state.authority.toBase58(), autoridad.publicKey.toBase58());
    for (const r of RECURSOS) {
      assert.equal(await balance(bovedas[r]), 19n, `banca ${r}`);
    }
  });

  it("registra al jugador creando sus 5 ATAs", async () => {
    await program.methods
      .registrarJugador()
      .accounts({
        partida,
        jugador: jugador.publicKey,
        mintMadera: mints.madera,
        mintArcilla: mints.arcilla,
        mintLana: mints.lana,
        mintTrigo: mints.trigo,
        mintPiedra: mints.piedra,
        ataMadera: atas.madera,
        ataArcilla: atas.arcilla,
        ataLana: atas.lana,
        ataTrigo: atas.trigo,
        ataPiedra: atas.piedra,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([jugador])
      .rpc();

    for (const r of RECURSOS) {
      assert.equal(await balance(atas[r]), 0n, `ata ${r}`);
    }
  });

  it("reparte recursos del dado: la banca entrega cartas al jugador", async () => {
    // Producción simulada: 3 madera + 1 lana.
    for (const [r, n] of [
      ["madera", 3],
      ["lana", 1],
    ] as const) {
      await program.methods
        .repartir(new BN(n))
        .accounts({
          partida,
          autoridad: autoridad.publicKey,
          jugador: jugador.publicKey,
          mint: mints[r],
          boveda: bovedas[r],
          jugadorAta: atas[r],
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([autoridad])
        .rpc();
    }

    assert.equal(await balance(atas.madera), 3n);
    assert.equal(await balance(atas.lana), 1n);
    assert.equal(await balance(bovedas.madera), 16n);
  });

  it("construye una aldea pagando 1 de madera, arcilla, lana y trigo", async () => {
    // El jugador aún no tiene arcilla ni trigo: los reparte la banca.
    for (const [r, n] of [
      ["arcilla", 1],
      ["trigo", 1],
    ] as const) {
      await program.methods
        .repartir(new BN(n))
        .accounts({
          partida,
          autoridad: autoridad.publicKey,
          jugador: jugador.publicKey,
          mint: mints[r],
          boveda: bovedas[r],
          jugadorAta: atas[r],
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([autoridad])
        .rpc();
    }

    await program.methods
      .construir({ aldea: {} })
      .accounts({
        partida,
        jugador: jugador.publicKey,
        mintMadera: mints.madera,
        mintArcilla: mints.arcilla,
        mintLana: mints.lana,
        mintTrigo: mints.trigo,
        mintPiedra: mints.piedra,
        ataMadera: atas.madera,
        ataArcilla: atas.arcilla,
        ataLana: atas.lana,
        ataTrigo: atas.trigo,
        ataPiedra: atas.piedra,
        bovedaMadera: bovedas.madera,
        bovedaArcilla: bovedas.arcilla,
        bovedaLana: bovedas.lana,
        bovedaTrigo: bovedas.trigo,
        bovedaPiedra: bovedas.piedra,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([jugador])
      .rpc();

    // Gastó exactamente el costo de la aldea.
    assert.equal(await balance(atas.madera), 2n); // 3 - 1
    assert.equal(await balance(atas.arcilla), 0n); // 1 - 1
    assert.equal(await balance(atas.lana), 0n); // 1 - 1
    assert.equal(await balance(atas.trigo), 0n); // 1 - 1
    // La banca recuperó las cartas (16 madera + 1 devuelta = 17).
    assert.equal(await balance(bovedas.madera), 17n);
  });

  it("comercia con la banca 4:1", async () => {
    // El jugador tiene 2 de madera: la banca le da 2 más.
    await program.methods
      .repartir(new BN(2))
      .accounts({
        partida,
        autoridad: autoridad.publicKey,
        jugador: jugador.publicKey,
        mint: mints.madera,
        boveda: bovedas.madera,
        jugadorAta: atas.madera,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([autoridad])
      .rpc();

    await program.methods
      .comerciarBanco({ madera: {} }, { piedra: {} })
      .accounts({
        partida,
        jugador: jugador.publicKey,
        mintEntrega: mints.madera,
        mintRecibe: mints.piedra,
        ataEntrega: atas.madera,
        ataRecibe: atas.piedra,
        bovedaEntrega: bovedas.madera,
        bovedaRecibe: bovedas.piedra,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([jugador])
      .rpc();

    assert.equal(await balance(atas.madera), 0n); // 4 - 4
    assert.equal(await balance(atas.piedra), 1n); // recibió 1
    // Ciclo completo: 19 - 3 repartidas + 1 (aldea) - 2 repartidas + 4 (entregadas) = 19
    assert.equal(await balance(bovedas.madera), 19n);
  });

  it("ejecuta un robo: la víctima entrega 1 carta al ladrón", async () => {
    // Ladrón = la propia autoridad: se registra como jugador para tener ATAs.
    const ladronAtas: Record<string, PublicKey> = {};
    for (const r of RECURSOS) {
      ladronAtas[r] = getAssociatedTokenAddressSync(
        mints[r],
        autoridad.publicKey,
        false,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );
    }
    await program.methods
      .registrarJugador()
      .accounts({
        partida,
        jugador: autoridad.publicKey,
        mintMadera: mints.madera,
        mintArcilla: mints.arcilla,
        mintLana: mints.lana,
        mintTrigo: mints.trigo,
        mintPiedra: mints.piedra,
        ataMadera: ladronAtas.madera,
        ataArcilla: ladronAtas.arcilla,
        ataLana: ladronAtas.lana,
        ataTrigo: ladronAtas.trigo,
        ataPiedra: ladronAtas.piedra,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([autoridad])
      .rpc();
    const ladronAta = ladronAtas.piedra;

    await program.methods
      .robar({ piedra: {} })
      .accounts({
        partida,
        autoridad: autoridad.publicKey,
        victima: jugador.publicKey,
        ladron: autoridad.publicKey,
        mint: mints.piedra,
        victimaAta: atas.piedra,
        ladronAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([autoridad, jugador])
      .rpc();

    assert.equal(await balance(atas.piedra), 0n);
    assert.equal(await balance(ladronAta), 1n);
  });
});
