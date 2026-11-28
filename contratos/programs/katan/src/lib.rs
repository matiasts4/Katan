use anchor_lang::prelude::*;
use anchor_lang::system_program;

declare_id!("8xVmrDmzwLkn6oUbNcXZ2f6BeaBCQgxogTNbF3grUKzF");

pub const MATCH_ESCROW_SPACE: usize =
    8 + 32 + 8 + 1 + 1 + 1 + (32 * 4) + 8 + 8 + 1 + 32 + 32 + 8 + 8 + 8 + 1; // 285 bytes
pub const TRADE_OFFER_SPACE: usize = 8 + 32 + 32 + 32 + 8 + 1 + 1 + 1 + 1 + 1 + 8 + 1; // 126 bytes

#[program]
pub mod katan {
    use super::*;

    pub fn create_match(
        ctx: Context<CreateMatch>,
        match_id: u64,
        mode: u8,
        max_players: u8,
        stake_lamports: u64,
    ) -> Result<()> {
        require!(mode <= 1, ErrorCode::InvalidMode);
        require!((1..=4).contains(&max_players), ErrorCode::InvalidMaxPlayers);
        require!(stake_lamports > 0, ErrorCode::InvalidStake);

        let cpi_accounts = system_program::Transfer {
            from: ctx.accounts.host.to_account_info(),
            to: ctx.accounts.match_account.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.system_program.key(), cpi_accounts);
        system_program::transfer(cpi_ctx, stake_lamports)?;

        let now = Clock::get()?.unix_timestamp;
        let host_key = ctx.accounts.host.key();
        let match_account = &mut ctx.accounts.match_account;

        match_account.host = host_key;
        match_account.match_id = match_id;
        match_account.mode = mode;
        match_account.max_players = max_players;
        match_account.player_count = 1;
        match_account.players = [host_key, Pubkey::default(), Pubkey::default(), Pubkey::default()];
        match_account.stake_lamports = stake_lamports;
        match_account.pot_lamports = stake_lamports;
        match_account.status = if max_players == 1 { 1 } else { 0 };
        match_account.winner = Pubkey::default();
        match_account.final_board_hash = [0u8; 32];
        match_account.trade_count = 0;
        match_account.created_at = now;
        match_account.finished_at = 0;
        match_account.bump = ctx.bumps.match_account;

        Ok(())
    }

    pub fn join_match(ctx: Context<JoinMatch>) -> Result<()> {
        let stake_lamports = ctx.accounts.match_account.stake_lamports;
        let player_key = ctx.accounts.player.key();

        {
            let match_account = &ctx.accounts.match_account;
            require!(match_account.status == 0, ErrorCode::MatchNotOpen);
            require!(
                match_account.player_count < match_account.max_players,
                ErrorCode::MatchFull
            );
            let current_count = match_account.player_count as usize;
            require!(
                !match_account.players[..current_count].contains(&player_key),
                ErrorCode::AlreadyJoined
            );
        }

        let cpi_accounts = system_program::Transfer {
            from: ctx.accounts.player.to_account_info(),
            to: ctx.accounts.match_account.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.system_program.key(), cpi_accounts);
        system_program::transfer(cpi_ctx, stake_lamports)?;

        let match_account = &mut ctx.accounts.match_account;
        let idx = match_account.player_count as usize;
        match_account.players[idx] = player_key;
        match_account.player_count = match_account
            .player_count
            .checked_add(1)
            .ok_or(ErrorCode::MathOverflow)?;
        match_account.pot_lamports = match_account
            .pot_lamports
            .checked_add(stake_lamports)
            .ok_or(ErrorCode::MathOverflow)?;

        if match_account.player_count >= match_account.max_players {
            match_account.status = 1;
        }

        Ok(())
    }

    pub fn create_trade(
        ctx: Context<CreateTrade>,
        give_resource: u8,
        give_amount: u8,
        want_resource: u8,
        want_amount: u8,
    ) -> Result<()> {
        require!(give_resource <= 4 && want_resource <= 4, ErrorCode::InvalidResource);
        require!(give_amount > 0 && want_amount > 0, ErrorCode::InvalidAmount);

        let proposer_key = ctx.accounts.proposer.key();
        let match_key = ctx.accounts.match_account.key();
        let match_account = &mut ctx.accounts.match_account;

        require!(match_account.status == 1, ErrorCode::MatchNotActive);
        let count = match_account.player_count as usize;
        require!(
            match_account.players[..count].contains(&proposer_key),
            ErrorCode::Unauthorized
        );

        let trade_id = match_account.trade_count;
        match_account.trade_count = match_account
            .trade_count
            .checked_add(1)
            .ok_or(ErrorCode::MathOverflow)?;

        let trade_offer = &mut ctx.accounts.trade_offer;
        trade_offer.match_account = match_key;
        trade_offer.proposer = proposer_key;
        trade_offer.counterparty = Pubkey::default();
        trade_offer.trade_id = trade_id;
        trade_offer.give_resource = give_resource;
        trade_offer.give_amount = give_amount;
        trade_offer.want_resource = want_resource;
        trade_offer.want_amount = want_amount;
        trade_offer.status = 0;
        trade_offer.created_at = Clock::get()?.unix_timestamp;
        trade_offer.bump = ctx.bumps.trade_offer;

        Ok(())
    }

    pub fn accept_trade(ctx: Context<AcceptTrade>) -> Result<()> {
        let counterparty_key = ctx.accounts.counterparty.key();
        let match_account = &ctx.accounts.match_account;
        let trade_offer = &mut ctx.accounts.trade_offer;

        require!(match_account.status == 1, ErrorCode::MatchNotActive);
        require!(
            trade_offer.match_account == match_account.key(),
            ErrorCode::Unauthorized
        );
        require!(trade_offer.status == 0, ErrorCode::TradeNotOpen);

        let count = match_account.player_count as usize;
        require!(
            match_account.players[..count].contains(&counterparty_key),
            ErrorCode::Unauthorized
        );

        if match_account.max_players > 1 {
            require!(
                counterparty_key != trade_offer.proposer,
                ErrorCode::Unauthorized
            );
        }

        trade_offer.counterparty = counterparty_key;
        trade_offer.status = 1;

        Ok(())
    }

    pub fn finish_match(
        ctx: Context<FinishMatch>,
        winner: Pubkey,
        final_board_hash: [u8; 32],
    ) -> Result<()> {
        let host_key = ctx.accounts.host.key();
        let winner_account_key = ctx.accounts.winner_account.key();

        {
            let match_account = &ctx.accounts.match_account;
            require!(match_account.status == 1, ErrorCode::MatchNotActive);
            require!(match_account.host == host_key, ErrorCode::Unauthorized);
            require!(winner_account_key == winner, ErrorCode::InvalidWinner);
            let count = match_account.player_count as usize;
            require!(
                count >= 1 && match_account.players[..count].contains(&winner),
                ErrorCode::InvalidWinner
            );
        }

        let payout = ctx.accounts.match_account.pot_lamports;
        if payout > 0 {
            let rent_min = Rent::get()?.minimum_balance(MATCH_ESCROW_SPACE);
            let match_info = ctx.accounts.match_account.to_account_info();
            let winner_info = ctx.accounts.winner_account.to_account_info();

            let match_lamports = match_info.lamports();
            let winner_lamports = winner_info.lamports();
            let remaining = match_lamports
                .checked_sub(payout)
                .ok_or(ErrorCode::MathOverflow)?;
            require!(remaining >= rent_min, ErrorCode::MathOverflow);

            **match_info.try_borrow_mut_lamports()? = remaining;
            **winner_info.try_borrow_mut_lamports()? = winner_lamports
                .checked_add(payout)
                .ok_or(ErrorCode::MathOverflow)?;
        }

        let match_account = &mut ctx.accounts.match_account;
        match_account.pot_lamports = 0;
        match_account.status = 2;
        match_account.winner = winner;
        match_account.final_board_hash = final_board_hash;
        match_account.finished_at = Clock::get()?.unix_timestamp;

        Ok(())
    }

    pub fn cancel_match(ctx: Context<CancelMatch>) -> Result<()> {
        let host_key = ctx.accounts.host.key();

        {
            let match_account = &ctx.accounts.match_account;
            require!(match_account.host == host_key, ErrorCode::Unauthorized);
            require!(match_account.status == 0, ErrorCode::MatchNotOpen);
            require!(match_account.player_count == 1, ErrorCode::MatchNotOpen);
        }

        let refund = ctx.accounts.match_account.pot_lamports;
        if refund > 0 {
            let rent_min = Rent::get()?.minimum_balance(MATCH_ESCROW_SPACE);
            let match_info = ctx.accounts.match_account.to_account_info();
            let host_info = ctx.accounts.host.to_account_info();

            let match_lamports = match_info.lamports();
            let host_lamports = host_info.lamports();
            let remaining = match_lamports
                .checked_sub(refund)
                .ok_or(ErrorCode::MathOverflow)?;
            require!(remaining >= rent_min, ErrorCode::MathOverflow);

            **match_info.try_borrow_mut_lamports()? = remaining;
            **host_info.try_borrow_mut_lamports()? = host_lamports
                .checked_add(refund)
                .ok_or(ErrorCode::MathOverflow)?;
        }

        let match_account = &mut ctx.accounts.match_account;
        match_account.pot_lamports = 0;
        match_account.status = 3;

        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(match_id: u64)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub host: Signer<'info>,

    #[account(
        init,
        payer = host,
        space = MATCH_ESCROW_SPACE,
        seeds = [b"match".as_ref(), host.key().as_ref(), match_id.to_le_bytes().as_ref()],
        bump
    )]
    pub match_account: Account<'info, MatchEscrow>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinMatch<'info> {
    #[account(mut)]
    pub player: Signer<'info>,

    #[account(
        mut,
        seeds = [b"match".as_ref(), match_account.host.as_ref(), match_account.match_id.to_le_bytes().as_ref()],
        bump = match_account.bump
    )]
    pub match_account: Account<'info, MatchEscrow>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateTrade<'info> {
    #[account(mut)]
    pub proposer: Signer<'info>,

    #[account(
        mut,
        seeds = [b"match".as_ref(), match_account.host.as_ref(), match_account.match_id.to_le_bytes().as_ref()],
        bump = match_account.bump
    )]
    pub match_account: Account<'info, MatchEscrow>,

    #[account(
        init,
        payer = proposer,
        space = TRADE_OFFER_SPACE,
        seeds = [b"trade".as_ref(), match_account.key().as_ref(), match_account.trade_count.to_le_bytes().as_ref()],
        bump
    )]
    pub trade_offer: Account<'info, TradeOffer>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AcceptTrade<'info> {
    pub counterparty: Signer<'info>,

    #[account(
        seeds = [b"match".as_ref(), match_account.host.as_ref(), match_account.match_id.to_le_bytes().as_ref()],
        bump = match_account.bump
    )]
    pub match_account: Account<'info, MatchEscrow>,

    #[account(
        mut,
        seeds = [b"trade".as_ref(), match_account.key().as_ref(), trade_offer.trade_id.to_le_bytes().as_ref()],
        bump = trade_offer.bump
    )]
    pub trade_offer: Account<'info, TradeOffer>,
}

#[derive(Accounts)]
pub struct FinishMatch<'info> {
    pub host: Signer<'info>,

    #[account(
        mut,
        seeds = [b"match".as_ref(), match_account.host.as_ref(), match_account.match_id.to_le_bytes().as_ref()],
        bump = match_account.bump
    )]
    pub match_account: Account<'info, MatchEscrow>,

    /// CHECK: Verified inside finish_match against winner Pubkey and active players list.
    #[account(mut)]
    pub winner_account: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CancelMatch<'info> {
    #[account(mut)]
    pub host: Signer<'info>,

    #[account(
        mut,
        seeds = [b"match".as_ref(), match_account.host.as_ref(), match_account.match_id.to_le_bytes().as_ref()],
        bump = match_account.bump
    )]
    pub match_account: Account<'info, MatchEscrow>,
}

#[account]
pub struct MatchEscrow {
    pub host: Pubkey,
    pub match_id: u64,
    pub mode: u8,
    pub max_players: u8,
    pub player_count: u8,
    pub players: [Pubkey; 4],
    pub stake_lamports: u64,
    pub pot_lamports: u64,
    pub status: u8,
    pub winner: Pubkey,
    pub final_board_hash: [u8; 32],
    pub trade_count: u64,
    pub created_at: i64,
    pub finished_at: i64,
    pub bump: u8,
}

#[account]
pub struct TradeOffer {
    pub match_account: Pubkey,
    pub proposer: Pubkey,
    pub counterparty: Pubkey,
    pub trade_id: u64,
    pub give_resource: u8,
    pub give_amount: u8,
    pub want_resource: u8,
    pub want_amount: u8,
    pub status: u8,
    pub created_at: i64,
    pub bump: u8,
}

#[error_code]
pub enum ErrorCode {
    #[msg("Only authorized match participants may perform this action.")]
    Unauthorized,
    #[msg("Game mode must be 0 (Quick 7-Hex) or 1 (Classic 19-Hex).")]
    InvalidMode,
    #[msg("Max players must be between 1 and 4.")]
    InvalidMaxPlayers,
    #[msg("Match stake must be greater than zero lamports.")]
    InvalidStake,
    #[msg("Match is not open for joining or cancellation.")]
    MatchNotOpen,
    #[msg("Match is not currently active.")]
    MatchNotActive,
    #[msg("Match has already reached max players.")]
    MatchFull,
    #[msg("Player has already joined this match.")]
    AlreadyJoined,
    #[msg("Winner must match an active participant in this match.")]
    InvalidWinner,
    #[msg("Resource identifier must be between 0 and 4.")]
    InvalidResource,
    #[msg("Trade resource amounts must be greater than zero.")]
    InvalidAmount,
    #[msg("Trade offer is no longer open.")]
    TradeNotOpen,
    #[msg("Arithmetic overflow or insufficient rent-exempt lamports.")]
    MathOverflow,
}
