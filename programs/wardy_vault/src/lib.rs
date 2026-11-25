//! Wardy Agent vault.
//!
//! An AI agent's money sits in a vault owned by this program. It moves only when:
//! - the Wardy Agent guard key signs the payment (so the agent can't skip the check),
//! - the payment fits the owner's per-payment and daily caps (so a hacked guard can't drain it),
//! - the payee isn't flagged by this vault's own guard (so a scam one owner caught is refused by every vault that
//!   Wardy Agent guards; a stranger's flag never counts, so nobody can block an honest payee by flagging it),
//! - the same invoice hasn't been paid before (a receipt account per invoice makes a second payment fail),
//! - and the vault isn't frozen.
//!
//! The owner can always freeze, withdraw, and pay a held payment themselves.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

declare_id!("BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ");

pub const VAULT_SEED: &[u8] = b"vault";
pub const RECEIPT_SEED: &[u8] = b"receipt";
pub const FLAG_SEED: &[u8] = b"flag";
pub const ROOT_SEED: &[u8] = b"root";
pub const SECONDS_PER_DAY: i64 = 86_400;

#[program]
pub mod wardy_vault {
    use super::*;

    /// The owner opens a vault for one mint and names the Wardy Agent guard key.
    pub fn init_vault(
        ctx: Context<InitVault>,
        guard: Pubkey,
        per_payment_cap: u64,
        daily_cap: u64,
    ) -> Result<()> {
        require!(
            per_payment_cap > 0 && daily_cap >= per_payment_cap,
            WardyError::BadCaps
        );
        let vault = &mut ctx.accounts.vault;
        vault.owner = ctx.accounts.owner.key();
        vault.guard = guard;
        vault.mint = ctx.accounts.mint.key();
        vault.per_payment_cap = per_payment_cap;
        vault.daily_cap = daily_cap;
        vault.spent_today = 0;
        vault.day = today()?;
        vault.frozen = false;
        vault.payments = 0;
        vault.bump = ctx.bumps.vault;
        Ok(())
    }

    /// The owner changes the guard key or the caps.
    pub fn set_policy(
        ctx: Context<OwnerOnly>,
        guard: Pubkey,
        per_payment_cap: u64,
        daily_cap: u64,
    ) -> Result<()> {
        require!(
            per_payment_cap > 0 && daily_cap >= per_payment_cap,
            WardyError::BadCaps
        );
        let vault = &mut ctx.accounts.vault;
        vault.guard = guard;
        vault.per_payment_cap = per_payment_cap;
        vault.daily_cap = daily_cap;
        Ok(())
    }

    /// The owner or the guard stops all payments. Only the owner can undo it.
    pub fn freeze(ctx: Context<Freeze>) -> Result<()> {
        let vault = &mut ctx.accounts.vault;
        let who = ctx.accounts.signer.key();
        require!(
            who == vault.owner || who == vault.guard,
            WardyError::NotOwnerOrGuard
        );
        vault.frozen = true;
        emit!(VaultFrozen {
            vault: vault.key(),
            by: who
        });
        Ok(())
    }

    pub fn unfreeze(ctx: Context<OwnerOnly>) -> Result<()> {
        ctx.accounts.vault.frozen = false;
        Ok(())
    }

    /// Wardy Agent pays after an ALLOW verdict. Every rule in the module comment applies.
    pub fn pay(
        ctx: Context<Pay>,
        amount: u64,
        invoice_hash: [u8; 32],
        verdict_hash: [u8; 32],
    ) -> Result<()> {
        require!(amount > 0, WardyError::ZeroAmount);
        let vault = &mut ctx.accounts.vault;
        require!(!vault.frozen, WardyError::Frozen);
        require!(
            amount <= vault.per_payment_cap,
            WardyError::OverPerPaymentCap
        );
        let day = today()?;
        if day != vault.day {
            vault.day = day;
            vault.spent_today = 0;
        }
        let spent = vault
            .spent_today
            .checked_add(amount)
            .ok_or(WardyError::Overflow)?;
        require!(spent <= vault.daily_cap, WardyError::OverDailyCap);
        require_not_flagged(&ctx.accounts.flag)?;
        vault.spent_today = spent;
        settle(
            vault,
            &ctx.accounts.vault_token,
            &ctx.accounts.payee_token,
            &ctx.accounts.mint,
            &ctx.accounts.token_program,
            &mut ctx.accounts.receipt,
            ctx.bumps.receipt,
            amount,
            invoice_hash,
            verdict_hash,
            false,
        )
    }

    /// The owner pays a held payment themselves: caps and the network don't apply, the duplicate rule still does.
    pub fn owner_pay(
        ctx: Context<OwnerPay>,
        amount: u64,
        invoice_hash: [u8; 32],
        verdict_hash: [u8; 32],
    ) -> Result<()> {
        require!(amount > 0, WardyError::ZeroAmount);
        let vault = &mut ctx.accounts.vault;
        require!(!vault.frozen, WardyError::Frozen);
        settle(
            vault,
            &ctx.accounts.vault_token,
            &ctx.accounts.payee_token,
            &ctx.accounts.mint,
            &ctx.accounts.token_program,
            &mut ctx.accounts.receipt,
            ctx.bumps.receipt,
            amount,
            invoice_hash,
            verdict_hash,
            true,
        )
    }

    /// The owner takes money back out. Works while frozen, so a freeze never traps funds.
    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        let vault = &ctx.accounts.vault;
        let owner = vault.owner;
        let seeds: &[&[u8]] = &[VAULT_SEED, owner.as_ref(), &[vault.bump]];
        transfer_from_vault(
            &ctx.accounts.vault_token,
            &ctx.accounts.owner_token,
            &ctx.accounts.mint,
            &ctx.accounts.vault.to_account_info(),
            &ctx.accounts.token_program,
            seeds,
            amount,
        )
    }

    /// Publish a payee to the Wardy Network. Needs two independent detector families, or the owner's confirmation,
    /// and the reporter must run a vault (as owner or guard). Each flag lives under its reporter, so one reporter can't
    /// take or block another's: a vault reads only its own guard's flags. The reporter can revoke it.
    pub fn flag_payee(
        ctx: Context<FlagPayee>,
        payee: Pubkey,
        families: u8,
        owner_confirmed: bool,
        evidence_hash: [u8; 32],
    ) -> Result<()> {
        require!(
            families.count_ones() >= 2 || owner_confirmed,
            WardyError::NotEnoughEvidence
        );
        let reporter = ctx.accounts.reporter.key();
        let vault = &ctx.accounts.reporter_vault;
        require!(
            reporter == vault.owner || reporter == vault.guard,
            WardyError::NotOwnerOrGuard
        );
        let flag = &mut ctx.accounts.flag;
        flag.payee = payee;
        flag.reporter = reporter;
        flag.families = families;
        flag.owner_confirmed = owner_confirmed;
        flag.evidence_hash = evidence_hash;
        flag.created_at = Clock::get()?.unix_timestamp;
        flag.revoked = false;
        flag.bump = ctx.bumps.flag;
        emit!(PayeeFlagged {
            payee,
            reporter,
            families,
            evidence_hash
        });
        Ok(())
    }

    /// Withdraws the flag and closes its account, so the same payee can be flagged again if it turns bad later.
    pub fn revoke_flag(ctx: Context<RevokeFlag>) -> Result<()> {
        let flag = &mut ctx.accounts.flag;
        flag.revoked = true;
        emit!(FlagRevoked {
            payee: flag.payee,
            reporter: flag.reporter
        });
        Ok(())
    }

    /// Start anchoring a reporter's signed report feed: the Merkle root and how many reports it covers.
    pub fn init_root(ctx: Context<InitRoot>, root: [u8; 32], count: u64) -> Result<()> {
        let anchor = &mut ctx.accounts.anchor;
        anchor.reporter = ctx.accounts.reporter.key();
        anchor.root = root;
        anchor.count = count;
        anchor.updated_at = Clock::get()?.unix_timestamp;
        anchor.bump = ctx.bumps.anchor;
        Ok(())
    }

    /// Move the anchor forward. The count can never go down, so reports can't be quietly dropped.
    pub fn update_root(ctx: Context<UpdateRoot>, root: [u8; 32], count: u64) -> Result<()> {
        let anchor = &mut ctx.accounts.anchor;
        require!(count >= anchor.count, WardyError::CountShrank);
        anchor.root = root;
        anchor.count = count;
        anchor.updated_at = Clock::get()?.unix_timestamp;
        Ok(())
    }
}

fn today() -> Result<i64> {
    Ok(Clock::get()?.unix_timestamp.div_euclid(SECONDS_PER_DAY))
}

/// The flag account is always passed, at the address derived from the vault's guard and the payee, so a caller can't
/// hide it. Only the guard's own flags count: a flag anyone else made sits at another address.
fn require_not_flagged(flag: &UncheckedAccount) -> Result<()> {
    if flag.owner != &crate::ID || flag.data_is_empty() {
        return Ok(());
    }
    let data = flag.try_borrow_data()?;
    let parsed = Flag::try_deserialize(&mut &data[..])?;
    require!(parsed.revoked, WardyError::PayeeFlagged);
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn settle<'info>(
    vault: &mut Account<'info, Vault>,
    vault_token: &InterfaceAccount<'info, TokenAccount>,
    payee_token: &InterfaceAccount<'info, TokenAccount>,
    mint: &InterfaceAccount<'info, Mint>,
    token_program: &Interface<'info, TokenInterface>,
    receipt: &mut Account<'info, Receipt>,
    receipt_bump: u8,
    amount: u64,
    invoice_hash: [u8; 32],
    verdict_hash: [u8; 32],
    by_owner: bool,
) -> Result<()> {
    vault.payments = vault.payments.checked_add(1).ok_or(WardyError::Overflow)?;
    receipt.vault = vault.key();
    receipt.invoice_hash = invoice_hash;
    receipt.verdict_hash = verdict_hash;
    receipt.payee = payee_token.owner;
    receipt.amount = amount;
    receipt.paid_at = Clock::get()?.unix_timestamp;
    receipt.by_owner = by_owner;
    receipt.bump = receipt_bump;
    let owner = vault.owner;
    let bump = vault.bump;
    let seeds: &[&[u8]] = &[VAULT_SEED, owner.as_ref(), &[bump]];
    transfer_from_vault(
        vault_token,
        payee_token,
        mint,
        &vault.to_account_info(),
        token_program,
        seeds,
        amount,
    )?;
    emit!(Paid {
        vault: vault.key(),
        payee: payee_token.owner,
        amount,
        invoice_hash,
        verdict_hash,
        by_owner
    });
    Ok(())
}

fn transfer_from_vault<'info>(
    from: &InterfaceAccount<'info, TokenAccount>,
    to: &InterfaceAccount<'info, TokenAccount>,
    mint: &InterfaceAccount<'info, Mint>,
    authority: &AccountInfo<'info>,
    token_program: &Interface<'info, TokenInterface>,
    seeds: &[&[u8]],
    amount: u64,
) -> Result<()> {
    let signer = &[seeds];
    let accounts = TransferChecked {
        from: from.to_account_info(),
        mint: mint.to_account_info(),
        to: to.to_account_info(),
        authority: authority.clone(),
    };
    let cpi = CpiContext::new_with_signer(token_program.key(), accounts, signer);
    token_interface::transfer_checked(cpi, amount, mint.decimals)
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub owner: Pubkey,
    pub guard: Pubkey,
    pub mint: Pubkey,
    pub per_payment_cap: u64,
    pub daily_cap: u64,
    pub spent_today: u64,
    pub day: i64,
    pub frozen: bool,
    pub payments: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub vault: Pubkey,
    pub invoice_hash: [u8; 32],
    pub verdict_hash: [u8; 32],
    pub payee: Pubkey,
    pub amount: u64,
    pub paid_at: i64,
    pub by_owner: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Flag {
    pub payee: Pubkey,
    pub reporter: Pubkey,
    /// One bit per detector family that fired, so "two independent families" is checkable on chain.
    pub families: u8,
    pub owner_confirmed: bool,
    /// sha256 of the signed report. The report itself lives in the public feed; never private text.
    pub evidence_hash: [u8; 32],
    pub created_at: i64,
    pub revoked: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct RootAnchor {
    pub reporter: Pubkey,
    pub root: [u8; 32],
    pub count: u64,
    pub updated_at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(init, payer = owner, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED, owner.key().as_ref()], bump)]
    pub vault: Account<'info, Vault>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        init,
        payer = owner,
        associated_token::mint = mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program,
    )]
    pub vault_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OwnerOnly<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ WardyError::NotOwner, seeds = [VAULT_SEED, owner.key().as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

#[derive(Accounts)]
pub struct Freeze<'info> {
    pub signer: Signer<'info>,
    #[account(mut, seeds = [VAULT_SEED, vault.owner.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

#[derive(Accounts)]
#[instruction(amount: u64, invoice_hash: [u8; 32])]
pub struct Pay<'info> {
    #[account(mut)]
    pub guard: Signer<'info>,
    #[account(
        mut,
        has_one = guard @ WardyError::NotGuard,
        has_one = mint @ WardyError::WrongMint,
        seeds = [VAULT_SEED, vault.owner.as_ref()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, Vault>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program,
    )]
    pub vault_token: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub payee_token: InterfaceAccount<'info, TokenAccount>,
    /// CHECK: address is derived from this vault's guard and the payee's wallet; read only when it belongs to this program.
    #[account(seeds = [FLAG_SEED, vault.guard.as_ref(), payee_token.owner.as_ref()], bump)]
    pub flag: UncheckedAccount<'info>,
    #[account(
        init,
        payer = guard,
        space = 8 + Receipt::INIT_SPACE,
        seeds = [RECEIPT_SEED, vault.key().as_ref(), invoice_hash.as_ref()],
        bump,
    )]
    pub receipt: Account<'info, Receipt>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(amount: u64, invoice_hash: [u8; 32])]
pub struct OwnerPay<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        has_one = owner @ WardyError::NotOwner,
        has_one = mint @ WardyError::WrongMint,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, Vault>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program,
    )]
    pub vault_token: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub payee_token: InterfaceAccount<'info, TokenAccount>,
    #[account(
        init,
        payer = owner,
        space = 8 + Receipt::INIT_SPACE,
        seeds = [RECEIPT_SEED, vault.key().as_ref(), invoice_hash.as_ref()],
        bump,
    )]
    pub receipt: Account<'info, Receipt>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub owner: Signer<'info>,
    #[account(
        has_one = owner @ WardyError::NotOwner,
        has_one = mint @ WardyError::WrongMint,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, Vault>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program,
    )]
    pub vault_token: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = owner, token::token_program = token_program)]
    pub owner_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
#[instruction(payee: Pubkey)]
pub struct FlagPayee<'info> {
    #[account(mut)]
    pub reporter: Signer<'info>,
    #[account(seeds = [VAULT_SEED, reporter_vault.owner.as_ref()], bump = reporter_vault.bump)]
    pub reporter_vault: Account<'info, Vault>,
    #[account(init, payer = reporter, space = 8 + Flag::INIT_SPACE, seeds = [FLAG_SEED, reporter.key().as_ref(), payee.as_ref()], bump)]
    pub flag: Account<'info, Flag>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RevokeFlag<'info> {
    #[account(mut)]
    pub reporter: Signer<'info>,
    #[account(
        mut,
        close = reporter,
        has_one = reporter @ WardyError::NotReporter,
        seeds = [FLAG_SEED, reporter.key().as_ref(), flag.payee.as_ref()],
        bump = flag.bump,
    )]
    pub flag: Account<'info, Flag>,
}

#[derive(Accounts)]
pub struct InitRoot<'info> {
    #[account(mut)]
    pub reporter: Signer<'info>,
    #[account(init, payer = reporter, space = 8 + RootAnchor::INIT_SPACE, seeds = [ROOT_SEED, reporter.key().as_ref()], bump)]
    pub anchor: Account<'info, RootAnchor>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateRoot<'info> {
    pub reporter: Signer<'info>,
    #[account(mut, has_one = reporter @ WardyError::NotReporter, seeds = [ROOT_SEED, reporter.key().as_ref()], bump = anchor.bump)]
    pub anchor: Account<'info, RootAnchor>,
}

#[event]
pub struct Paid {
    pub vault: Pubkey,
    pub payee: Pubkey,
    pub amount: u64,
    pub invoice_hash: [u8; 32],
    pub verdict_hash: [u8; 32],
    pub by_owner: bool,
}

#[event]
pub struct VaultFrozen {
    pub vault: Pubkey,
    pub by: Pubkey,
}

#[event]
pub struct PayeeFlagged {
    pub payee: Pubkey,
    pub reporter: Pubkey,
    pub families: u8,
    pub evidence_hash: [u8; 32],
}

#[event]
pub struct FlagRevoked {
    pub payee: Pubkey,
    pub reporter: Pubkey,
}

#[error_code]
pub enum WardyError {
    #[msg("Caps must be above zero, and the daily cap at least the per-payment cap")]
    BadCaps,
    #[msg("Only the vault owner can do this")]
    NotOwner,
    #[msg("Only the Wardy Agent guard can pay")]
    NotGuard,
    #[msg("Only the vault owner or its guard can do this")]
    NotOwnerOrGuard,
    #[msg("Only the reporter can revoke this flag")]
    NotReporter,
    #[msg("This vault holds a different token")]
    WrongMint,
    #[msg("The vault is frozen")]
    Frozen,
    #[msg("Amount must be above zero")]
    ZeroAmount,
    #[msg("Over the per-payment cap")]
    OverPerPaymentCap,
    #[msg("Over the daily cap")]
    OverDailyCap,
    #[msg("This payee is flagged in the Wardy Network")]
    PayeeFlagged,
    #[msg("A public flag needs two detector families or the owner's confirmation")]
    NotEnoughEvidence,
    #[msg("The anchored report count can't go down")]
    CountShrank,
    #[msg("Arithmetic overflow")]
    Overflow,
}
