use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount};

// El ID se actualiza con el generado por `anchor build`
// (target/deploy/catan_game-keypair.json).
declare_id!("7auM1HgjALeew8sG7bgq4Gs2jrJHCb8XXBPHaPxjzSnK");

/// Catán clásico: 19 cartas por recurso en la banca.
const CARTAS_POR_RECURSO: u64 = 19;
/// Comercio con la banca sin puertos: 4 cartas iguales -> 1 a elección.
pub const CAMBIO_BANCA: u64 = 4;

// ---------------------------------------------------------------------------
// RECURSOS Y EDIFICIOS
// ---------------------------------------------------------------------------

/// Los 5 recursos de Catán. El índice define el orden en todos los arrays.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Recurso {
    Madera, // 0
    Arcilla, // 1
    Lana, // 2
    Trigo, // 3
    Piedra, // 4
}

/// Lo que se puede construir y su costo en recursos.
/// Costos oficiales de Catán (orden: madera, arcilla, lana, trigo, piedra):
///   Camino  = 1 madera  + 1 arcilla
///   Aldea   = 1 madera  + 1 arcilla + 1 lana + 1 trigo
/// Ciudad  = 2 trigo   + 3 piedra (reemplaza una aldea)
///   Carta   = 1 lana    + 1 trigo  + 1 piedra
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Edificio {
    Camino,
    Aldea,
    Ciudad,
    CartaDesarrollo,
}

impl Edificio {
    pub fn costos(&self) -> [u64; 5] {
        match self {
            Edificio::Camino => [1, 1, 0, 0, 0],
            Edificio::Aldea => [1, 1, 1, 1, 0],
            Edificio::Ciudad => [0, 0, 0, 2, 3],
            Edificio::CartaDesarrollo => [0, 0, 1, 1, 1],
        }
    }
}

// ---------------------------------------------------------------------------
// ESTADO
// ---------------------------------------------------------------------------

/// Cuenta única de la partida (PDA `[b"partida"]`).
/// La PDA `partida` es dueña de los 5 mints y de las 5 bóvedas de la banca,
/// por eso puede acuñar, repartir y recibir cartas sin que nadie más firme.
#[account]
pub struct Partida {
    /// Wallet que controla el juego (la lógica del tablero): firma `repartir` y `robar`.
    pub authority: Pubkey,
    pub bump: u8,
    /// Mints de los 5 recursos, en orden [madera, arcilla, lana, trigo, piedra].
    /// Deterministas: PDA `[b"mint", nombre]`.
    pub mints: [Pubkey; 5],
}

impl Partida {
    pub fn mint_de(&self, recurso: Recurso) -> Pubkey {
        self.mints[recurso as usize]
    }
}

// ---------------------------------------------------------------------------
// ERRORES
// ---------------------------------------------------------------------------

#[error_code]
pub enum ErrorCode {
    #[msg("El mint indicado no es un recurso de esta partida")]
    MintInvalido,
    #[msg("La wallet que firma no es la autoridad de la partida")]
    NoAutoridad,
    #[msg("No se puede comerciar un recurso por el mismo recurso")]
    RecursoIgual,
    #[msg("La banca no tiene stock de ese recurso")]
    SinStockBanca,
}

// ---------------------------------------------------------------------------
// EVENTOS (la UI los escucha para actualizar el tablero)
// ---------------------------------------------------------------------------

#[event]
pub struct PartidaIniciada {
    pub autoridad: Pubkey,
    pub mints: [Pubkey; 5],
}

#[event]
pub struct JugadorRegistrado {
    pub jugador: Pubkey,
}

#[event]
pub struct RecursosRepartidos {
    pub jugador: Pubkey,
    pub mint: Pubkey,
    pub cantidad: u64,
}

#[event]
pub struct Construido {
    pub jugador: Pubkey,
    pub edificio: Edificio,
    /// Cartas devueltas a la banca por recurso: [madera, arcilla, lana, trigo, piedra]
    pub costo: [u64; 5],
}

#[event]
pub struct ComercioConBanca {
    pub jugador: Pubkey,
    pub entrega: Recurso,
    pub recibe: Recurso,
}

#[event]
pub struct Robo {
    pub victima: Pubkey,
    pub ladron: Pubkey,
    pub recurso: Recurso,
}

// ---------------------------------------------------------------------------
// PROGRAMA
// ---------------------------------------------------------------------------

#[program]
pub mod catan_game {
    use super::*;

    // -------------------------------------------------------------------------
    // 1. INICIAR PARTIDA
    // -------------------------------------------------------------------------

    /// Crea la PDA `partida`, los 5 mints de recursos y las 5 bóvedas de la
    /// banca, y acuña 19 cartas de cada recurso en la banca.
    /// La banca mantiene el ciclo completo: las cartas que los jugadores pagan
    /// al construir vuelven a la bóveda y pueden re-distribuirse (total 19).
    /// Solo puede existir UNA partida por deployment (PDA única).
    pub fn iniciar_partida(ctx: Context<IniciarPartida>) -> Result<()> {
        let partida = &mut ctx.accounts.partida;

        partida.authority = ctx.accounts.autoridad.key();
        partida.bump = ctx.bumps.partida;
        partida.mints = [
            ctx.accounts.mint_madera.key(),
            ctx.accounts.mint_arcilla.key(),
            ctx.accounts.mint_lana.key(),
            ctx.accounts.mint_trigo.key(),
            ctx.accounts.mint_piedra.key(),
        ];

        // La PDA `partida` firma como autoridad de mint y dueña de las bóvedas.
        let signer_seeds = &[b"partida".as_ref(), &[partida.bump]];

        let flujos: [(&Account<Mint>, &Account<TokenAccount>); 5] = [
            (&ctx.accounts.mint_madera, &ctx.accounts.boveda_madera),
            (&ctx.accounts.mint_arcilla, &ctx.accounts.boveda_arcilla),
            (&ctx.accounts.mint_lana, &ctx.accounts.boveda_lana),
            (&ctx.accounts.mint_trigo, &ctx.accounts.boveda_trigo),
            (&ctx.accounts.mint_piedra, &ctx.accounts.boveda_piedra),
        ];

        for (mint, boveda) in flujos.iter() {
            token::mint_to(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    token::MintTo {
                        mint: mint.to_account_info(),
                        to: boveda.to_account_info(),
                        authority: partida.to_account_info(),
                    },
                    &[signer_seeds],
                ),
                CARTAS_POR_RECURSO,
            )?;
        }

        emit!(PartidaIniciada {
            autoridad: partida.authority,
            mints: partida.mints,
        });
        Ok(())
    }

    // -------------------------------------------------------------------------
    // 2. REGISTRAR JUGADOR
    // -------------------------------------------------------------------------

    /// Crea las 5 cuentas de token (ATAs) del jugador en su wallet.
    /// A partir de aquí sus cartas de Catán viven en su wallet Phantom:
    /// las ve, las puede mandar a otra wallet y el programa las mueve al
    /// repartir / cobrar / comerciar. La firma el propio jugador.
    pub fn registrar_jugador(ctx: Context<RegistrarJugador>) -> Result<()> {
        let partida = &ctx.accounts.partida;
        // Sanity: los mints pasados son los de esta partida.
        require_keys_eq!(ctx.accounts.mint_madera.key(), partida.mints[0], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_arcilla.key(), partida.mints[1], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_lana.key(), partida.mints[2], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_trigo.key(), partida.mints[3], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_piedra.key(), partida.mints[4], ErrorCode::MintInvalido);

        emit!(JugadorRegistrado {
            jugador: ctx.accounts.jugador.key()
        });
        Ok(())
    }

    // -------------------------------------------------------------------------
    // 3. REPARTIR (producción del dado)
    // -------------------------------------------------------------------------

    /// La banca entrega `cantidad` cartas del recurso `mint` a la cuenta
    /// del jugador. Solo la autoridad del juego (la lógica del tablero, que
    /// tira el dado y sabe quién produce) puede llamarla.
    pub fn repartir(ctx: Context<Repartir>, cantidad: u64) -> Result<()> {
        let partida = &ctx.accounts.partida;
        require!(
            partida.mints.contains(&ctx.accounts.mint.key()),
            ErrorCode::MintInvalido
        );

        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                token::Transfer {
                    from: ctx.accounts.boveda.to_account_info(),
                    to: ctx.accounts.jugador_ata.to_account_info(),
                    authority: partida.to_account_info(),
                },
                &[&[b"partida".as_ref(), &[partida.bump]]],
            ),
            cantidad,
        )?;

        emit!(RecursosRepartidos {
            jugador: ctx.accounts.jugador_ata.owner,
            mint: ctx.accounts.mint.key(),
            cantidad,
        });
        Ok(())
    }

    // -------------------------------------------------------------------------
    // 4. CONSTRUIR
    // -------------------------------------------------------------------------

    /// El jugador construye y paga las cartas a la banca (vuelven a la bóveda
    /// y la banca las puede re-distribuir: siempre hay 19 de cada una).
    /// Firma el jugador desde su wallet (Phantom).
    pub fn construir(ctx: Context<Construir>, edificio: Edificio) -> Result<()> {
        let partida = &ctx.accounts.partida;
        require_keys_eq!(ctx.accounts.mint_madera.key(), partida.mints[0], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_arcilla.key(), partida.mints[1], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_lana.key(), partida.mints[2], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_trigo.key(), partida.mints[3], ErrorCode::MintInvalido);
        require_keys_eq!(ctx.accounts.mint_piedra.key(), partida.mints[4], ErrorCode::MintInvalido);

        let costos = edificio.costos();

        // Pago de cada recurso que cuesta el edificio (los que valen 0 se saltan).
        pagar(&ctx.accounts.token_program, &ctx.accounts.jugador, &ctx.accounts.ata_madera, &ctx.accounts.boveda_madera, costos[0])?;
        pagar(&ctx.accounts.token_program, &ctx.accounts.jugador, &ctx.accounts.ata_arcilla, &ctx.accounts.boveda_arcilla, costos[1])?;
        pagar(&ctx.accounts.token_program, &ctx.accounts.jugador, &ctx.accounts.ata_lana, &ctx.accounts.boveda_lana, costos[2])?;
        pagar(&ctx.accounts.token_program, &ctx.accounts.jugador, &ctx.accounts.ata_trigo, &ctx.accounts.boveda_trigo, costos[3])?;
        pagar(&ctx.accounts.token_program, &ctx.accounts.jugador, &ctx.accounts.ata_piedra, &ctx.accounts.boveda_piedra, costos[4])?;

        emit!(Construido {
            jugador: ctx.accounts.jugador.key(),
            edificio,
            costo: costos,
        });
        Ok(())
    }

    // -------------------------------------------------------------------------
    // 5. COMERCIO CON LA BANCA (4:1)
    // -------------------------------------------------------------------------

    /// El jugador entrega 4 cartas de `entrega` y recibe 1 de `recibe`.
    /// Firma el jugador desde su wallet (Phantom).
    pub fn comerciar_banco(
        ctx: Context<ComerciarBanco>,
        entrega: Recurso,
        recibe: Recurso,
    ) -> Result<()> {
        let partida = &ctx.accounts.partida;
        require!(entrega != recibe, ErrorCode::RecursoIgual);
        require_keys_eq!(
            ctx.accounts.mint_entrega.key(),
            partida.mint_de(entrega),
            ErrorCode::MintInvalido
        );
        require_keys_eq!(
            ctx.accounts.mint_recibe.key(),
            partida.mint_de(recibe),
            ErrorCode::MintInvalido
        );
        // Stock de la banca para el recurso pedido.
        require!(ctx.accounts.boveda_recibe.amount >= 1, ErrorCode::SinStockBanca);

        // 1) El jugador paga 4 cartas del recurso que entrega.
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                token::Transfer {
                    from: ctx.accounts.ata_entrega.to_account_info(),
                    to: ctx.accounts.boveda_entrega.to_account_info(),
                    authority: ctx.accounts.jugador.to_account_info(),
                },
            ),
            CAMBIO_BANCA,
        )?;

        // 2) La banca entrega 1 carta del recurso pedido.
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                token::Transfer {
                    from: ctx.accounts.boveda_recibe.to_account_info(),
                    to: ctx.accounts.ata_recibe.to_account_info(),
                    authority: partida.to_account_info(),
                },
                &[&[b"partida".as_ref(), &[partida.bump]]],
            ),
            1,
        )?;

        emit!(ComercioConBanca {
            jugador: ctx.accounts.jugador.key(),
            entrega,
            recibe,
        });
        Ok(())
    }

    // -------------------------------------------------------------------------
    // 6. ROBO DEL LADRÓN
    // -------------------------------------------------------------------------

    /// Robo cuando sale 7 (o carta Caballero): la víctima pierde 1 carta del
    /// recurso elegido y el ladrón la recibe.
    /// Firman la autoridad (valida que el robo corresponde según el tablero)
    /// y la víctima (Phantom pide confirmación: "te robaron, entrega la carta").
    pub fn robar(ctx: Context<Robar>, recurso: Recurso) -> Result<()> {
        let partida = &ctx.accounts.partida;
        require_keys_eq!(
            ctx.accounts.mint.key(),
            partida.mint_de(recurso),
            ErrorCode::MintInvalido
        );

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                token::Transfer {
                    from: ctx.accounts.victima_ata.to_account_info(),
                    to: ctx.accounts.ladron_ata.to_account_info(),
                    authority: ctx.accounts.victima.to_account_info(),
                },
            ),
            1,
        )?;

        emit!(Robo {
            victima: ctx.accounts.victima.key(),
            ladron: ctx.accounts.ladron.key(),
            recurso,
        });
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------

/// Transfiere `monto` cartas del jugador (su ATA) a la bóveda de la banca.
/// El jugador firma como dueño del ATA (CPI sin seeds).
fn pagar<'info>(
    token_program: &Program<'info, Token>,
    jugador: &Signer<'info>,
    ata: &Account<'info, TokenAccount>,
    boveda: &Account<'info, TokenAccount>,
    monto: u64,
) -> Result<()> {
    if monto == 0 {
        return Ok(());
    }
    token::transfer(
        CpiContext::new(
            token_program.key(),
            token::Transfer {
                from: ata.to_account_info(),
                to: boveda.to_account_info(),
                authority: jugador.to_account_info(),
            },
        ),
        monto,
    )
}

// ---------------------------------------------------------------------------
// CONTEXTOS
// ---------------------------------------------------------------------------

#[derive(Accounts)]
pub struct IniciarPartida<'info> {
    /// PDA única de la partida.
    #[account(
        init,
        payer = autoridad,
        space = 8 + 32 + 1 + 5 * 32, // discriminator + authority + bump + 5 mints
        seeds = [b"partida"],
        bump
    )]
    pub partida: Account<'info, Partida>,

    // Mints deterministas de los 5 recursos (0 decimales = cartas enteras).
    // La autoridad del mint es la PDA partida: solo el juego acuña.
    #[account(
        init,
        payer = autoridad,
        seeds = [b"mint".as_ref(), b"madera".as_ref()],
        bump,
        mint::decimals = 0,
        mint::authority = partida
    )]
    pub mint_madera: Account<'info, Mint>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"mint".as_ref(), b"arcilla".as_ref()],
        bump,
        mint::decimals = 0,
        mint::authority = partida
    )]
    pub mint_arcilla: Account<'info, Mint>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"mint".as_ref(), b"lana".as_ref()],
        bump,
        mint::decimals = 0,
        mint::authority = partida
    )]
    pub mint_lana: Account<'info, Mint>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"mint".as_ref(), b"trigo".as_ref()],
        bump,
        mint::decimals = 0,
        mint::authority = partida
    )]
    pub mint_trigo: Account<'info, Mint>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"mint".as_ref(), b"piedra".as_ref()],
        bump,
        mint::decimals = 0,
        mint::authority = partida
    )]
    pub mint_piedra: Account<'info, Mint>,

    // Bóvedas de la banca: cuentas de token deterministas propiedad de la PDA partida.
    #[account(
        init,
        payer = autoridad,
        seeds = [b"boveda".as_ref(), b"madera".as_ref()],
        bump,
        token::mint = mint_madera,
        token::authority = partida
    )]
    pub boveda_madera: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"boveda".as_ref(), b"arcilla".as_ref()],
        bump,
        token::mint = mint_arcilla,
        token::authority = partida
    )]
    pub boveda_arcilla: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"boveda".as_ref(), b"lana".as_ref()],
        bump,
        token::mint = mint_lana,
        token::authority = partida
    )]
    pub boveda_lana: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"boveda".as_ref(), b"trigo".as_ref()],
        bump,
        token::mint = mint_trigo,
        token::authority = partida
    )]
    pub boveda_trigo: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = autoridad,
        seeds = [b"boveda".as_ref(), b"piedra".as_ref()],
        bump,
        token::mint = mint_piedra,
        token::authority = partida
    )]
    pub boveda_piedra: Account<'info, TokenAccount>,

    /// Wallet que inicia la partida y queda como autoridad del juego.
    #[account(mut)]
    pub autoridad: Signer<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct RegistrarJugador<'info> {
    #[account(seeds = [b"partida"], bump = partida.bump)]
    pub partida: Account<'info, Partida>,

    /// El jugador se registra a sí mismo y paga sus 5 cuentas de token.
    #[account(mut)]
    pub jugador: Signer<'info>,

    // Mints de los recursos (para crear los ATAs).
    #[account(seeds = [b"mint".as_ref(), b"madera".as_ref()], bump)]
    pub mint_madera: Account<'info, Mint>,
    #[account(seeds = [b"mint".as_ref(), b"arcilla".as_ref()], bump)]
    pub mint_arcilla: Account<'info, Mint>,
    #[account(seeds = [b"mint".as_ref(), b"lana".as_ref()], bump)]
    pub mint_lana: Account<'info, Mint>,
    #[account(seeds = [b"mint".as_ref(), b"trigo".as_ref()], bump)]
    pub mint_trigo: Account<'info, Mint>,
    #[account(seeds = [b"mint".as_ref(), b"piedra".as_ref()], bump)]
    pub mint_piedra: Account<'info, Mint>,

    // ATAs del jugador: aquí viven sus cartas, visibles en Phantom.
    #[account(
        init,
        payer = jugador,
        associated_token::mint = mint_madera,
        associated_token::authority = jugador
    )]
    pub ata_madera: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = jugador,
        associated_token::mint = mint_arcilla,
        associated_token::authority = jugador
    )]
    pub ata_arcilla: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = jugador,
        associated_token::mint = mint_lana,
        associated_token::authority = jugador
    )]
    pub ata_lana: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = jugador,
        associated_token::mint = mint_trigo,
        associated_token::authority = jugador
    )]
    pub ata_trigo: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = jugador,
        associated_token::mint = mint_piedra,
        associated_token::authority = jugador
    )]
    pub ata_piedra: Account<'info, TokenAccount>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

#[derive(Accounts)]
pub struct Repartir<'info> {
    #[account(
        seeds = [b"partida"],
        bump = partida.bump,
        constraint = partida.authority == autoridad.key() @ ErrorCode::NoAutoridad
    )]
    pub partida: Account<'info, Partida>,
    /// La autoridad del juego firma: es quien tira el dado y decide quién produce.
    #[account(mut)]
    pub autoridad: Signer<'info>,

    /// Jugador que recibe las cartas (no necesita firmar).
    /// CHECK: su ownership del ATA se valida abajo con `token::authority`.
    pub jugador: AccountInfo<'info>,

    /// Mint del recurso que se reparte.
    pub mint: Account<'info, Mint>,

    /// Bóveda de la banca para ese recurso (sale de aquí).
    #[account(mut, token::mint = mint, token::authority = partida)]
    pub boveda: Account<'info, TokenAccount>,

    /// ATA del jugador para ese recurso (llega aquí, dentro de su wallet).
    #[account(mut, token::mint = mint, token::authority = jugador)]
    pub jugador_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Construir<'info> {
    #[account(seeds = [b"partida"], bump = partida.bump)]
    pub partida: Account<'info, Partida>,

    /// El jugador firma y paga las cartas desde su wallet.
    #[account(mut)]
    pub jugador: Signer<'info>,

    // Box: 15 cuentas grandes, sin Box desborda el stack frame del BPF.
    #[account(seeds = [b"mint".as_ref(), b"madera".as_ref()], bump)]
    pub mint_madera: Box<Account<'info, Mint>>,
    #[account(seeds = [b"mint".as_ref(), b"arcilla".as_ref()], bump)]
    pub mint_arcilla: Box<Account<'info, Mint>>,
    #[account(seeds = [b"mint".as_ref(), b"lana".as_ref()], bump)]
    pub mint_lana: Box<Account<'info, Mint>>,
    #[account(seeds = [b"mint".as_ref(), b"trigo".as_ref()], bump)]
    pub mint_trigo: Box<Account<'info, Mint>>,
    #[account(seeds = [b"mint".as_ref(), b"piedra".as_ref()], bump)]
    pub mint_piedra: Box<Account<'info, Mint>>,

    // ATAs del jugador (paga desde su wallet).
    #[account(mut, token::mint = mint_madera, token::authority = jugador)]
    pub ata_madera: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint_arcilla, token::authority = jugador)]
    pub ata_arcilla: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint_lana, token::authority = jugador)]
    pub ata_lana: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint_trigo, token::authority = jugador)]
    pub ata_trigo: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint_piedra, token::authority = jugador)]
    pub ata_piedra: Box<Account<'info, TokenAccount>>,

    // Bóvedas de la banca (las cartas vuelven al banco).
    #[account(mut, seeds = [b"boveda".as_ref(), b"madera".as_ref()], bump, token::mint = mint_madera, token::authority = partida)]
    pub boveda_madera: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [b"boveda".as_ref(), b"arcilla".as_ref()], bump, token::mint = mint_arcilla, token::authority = partida)]
    pub boveda_arcilla: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [b"boveda".as_ref(), b"lana".as_ref()], bump, token::mint = mint_lana, token::authority = partida)]
    pub boveda_lana: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [b"boveda".as_ref(), b"trigo".as_ref()], bump, token::mint = mint_trigo, token::authority = partida)]
    pub boveda_trigo: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [b"boveda".as_ref(), b"piedra".as_ref()], bump, token::mint = mint_piedra, token::authority = partida)]
    pub boveda_piedra: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ComerciarBanco<'info> {
    #[account(seeds = [b"partida"], bump = partida.bump)]
    pub partida: Account<'info, Partida>,

    /// El jugador firma el intercambio.
    #[account(mut)]
    pub jugador: Signer<'info>,

    /// Mint del recurso que entrega (paga 4).
    /// CHECK: se valida contra `partida.mints` en el handler.
    pub mint_entrega: Account<'info, Mint>,
    /// Mint del recurso que recibe.
    /// CHECK: se valida contra `partida.mints` en el handler.
    pub mint_recibe: Account<'info, Mint>,

    // ATAs del jugador.
    #[account(mut, token::mint = mint_entrega, token::authority = jugador)]
    pub ata_entrega: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint_recibe, token::authority = jugador)]
    pub ata_recibe: Account<'info, TokenAccount>,

    // Bóvedas de la banca.
    #[account(mut, token::mint = mint_entrega, token::authority = partida)]
    pub boveda_entrega: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint_recibe, token::authority = partida)]
    pub boveda_recibe: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Robar<'info> {
    #[account(
        seeds = [b"partida"],
        bump = partida.bump,
        constraint = partida.authority == autoridad.key() @ ErrorCode::NoAutoridad
    )]
    pub partida: Account<'info, Partida>,
    /// La autoridad firma: valida que el tablero autoriza este robo.
    #[account(mut)]
    pub autoridad: Signer<'info>,

    /// La víctima firma la entrega de la carta (Phantom le pide confirmación).
    #[account(mut)]
    pub victima: Signer<'info>,

    /// El ladrón que recibe la carta (no firma).
    /// CHECK: su ownership del ATA se valida con `token::authority`.
    pub ladron: AccountInfo<'info>,

    /// Mint del recurso robado.
    /// CHECK: se valida contra `partida.mints` en el handler.
    pub mint: Account<'info, Mint>,

    #[account(mut, token::mint = mint, token::authority = victima)]
    pub victima_ata: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = ladron)]
    pub ladron_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}
