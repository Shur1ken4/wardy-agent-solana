// The vault program itself, run in LiteSVM (an in-memory Solana). It runs a fresh `anchor build` if there is one, and
// otherwise the committed binary, which is byte-for-byte the one deployed on devnet (see README).
import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { type Address, type KeyPairSigner } from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, getMintToInstruction, getTokenDecoder } from "@solana-program/token";
import {
  findFlagPda,
  findLockPda,
  findVaultPda,
  getFlagPayeeInstructionAsync,
  getFreezeInstruction,
  getInitRootInstructionAsync,
  getInitVaultInstructionAsync,
  getLockPolicyInstructionAsync,
  getOwnerPayInstructionAsync,
  getPayInstructionAsync,
  getRevokeFlagInstruction,
  getSetPolicyInstructionAsync,
  getUnfreezeInstructionAsync,
  getUpdateRootInstructionAsync,
  getWithdrawInstructionAsync,
} from "../src/solana/vault/index.js";
import { Chain, SO, USDC, decodeVault, hash } from "./support/vaultChain.js";

describe.skipIf(!existsSync(SO))("wardy_vault program", () => {
  let chain: Chain;
  let owner: KeyPairSigner;
  let guard: KeyPairSigner;
  let agentLike: KeyPairSigner;
  let mint: Address;
  let vault: Address;
  let vaultToken: Address;
  let shop: KeyPairSigner;
  let shopToken: Address;

  beforeEach(async () => {
    chain = new Chain();
    chain.setDay(20_000n);
    owner = await chain.user();
    guard = await chain.user();
    agentLike = await chain.user();
    shop = await chain.user();
    mint = await chain.mint(owner);
    [vault] = await findVaultPda({ owner: owner.address });
    await chain.ok(owner, [
      await getInitVaultInstructionAsync({ owner, mint, guard: guard.address, perPaymentCap: 10n * USDC, dailyCap: 25n * USDC }),
    ]);
    [vaultToken] = await findAssociatedTokenPda({ mint, owner: vault, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    await chain.ok(owner, [getMintToInstruction({ mint, token: vaultToken, mintAuthority: owner, amount: 100n * USDC })]);
    shopToken = await chain.ata(owner, mint, shop.address);
  });

  const pay = async (signer: KeyPairSigner, amount: bigint, invoice: number, payeeToken = shopToken, fromVault = vault) =>
    chain.send(signer, [
      await getPayInstructionAsync({
        guard: signer,
        vault: fromVault,
        mint,
        payeeToken,
        flag: await flagFor(payeeToken),
        amount,
        invoiceHash: hash(invoice),
        verdictHash: hash(200),
      }),
    ]);

  async function flagFor(tokenAccount: Address): Promise<Address> {
    const account = chain.svm.getAccount(tokenAccount);
    if (!account.exists) throw new Error("no token account");
    // The guard's flag: the only one a vault reads.
    return (await findFlagPda({ reporter: guard.address, payee: getTokenDecoder().decode(account.data).owner }))[0];
  }

  it("pays an allowed payment and records it", async () => {
    expect(await pay(guard, 4n * USDC, 1)).toBeNull();
    expect(chain.balance(shopToken)).toBe(4n * USDC);
    const state = decodeVault(chain, vault);
    expect(state.spentToday).toBe(4n * USDC);
    expect(state.payments).toBe(1n);
  });

  it("refuses anyone but the guard, so a worker agent can't pay by itself", async () => {
    expect(await pay(agentLike, 1n * USDC, 1)).toBe("NotGuard");
    expect(await pay(owner, 1n * USDC, 1)).toBe("NotGuard");
    expect(chain.balance(shopToken)).toBe(0n);
  });

  it("refuses the same invoice twice, even from the guard", async () => {
    expect(await pay(guard, 2n * USDC, 7)).toBeNull();
    expect(await pay(guard, 2n * USDC, 7)).toBe("AlreadyInUse");
    expect(chain.balance(shopToken)).toBe(2n * USDC);
  });

  it("holds the per-payment and daily caps, and resets the daily cap the next day", async () => {
    expect(await pay(guard, 11n * USDC, 1)).toBe("OverPerPaymentCap");
    expect(await pay(guard, 10n * USDC, 2)).toBeNull();
    expect(await pay(guard, 10n * USDC, 3)).toBeNull();
    expect(await pay(guard, 6n * USDC, 4)).toBe("OverDailyCap");
    chain.setDay(20_001n);
    expect(await pay(guard, 6n * USDC, 4)).toBeNull();
  });

  it("freezes on the guard's or owner's word, and only the owner unfreezes", async () => {
    await chain.ok(guard, [getFreezeInstruction({ signer: guard, vault })]);
    expect(await pay(guard, 1n * USDC, 1)).toBe("Frozen");
    expect(await chain.send(agentLike, [getFreezeInstruction({ signer: agentLike, vault })])).toBe("NotOwnerOrGuard");
    expect(await chain.send(guard, [await getUnfreezeInstructionAsync({ owner: guard, vault })])).not.toBeNull();
    await chain.ok(owner, [await getUnfreezeInstructionAsync({ owner })]);
    expect(await pay(guard, 1n * USDC, 1)).toBeNull();
  });

  it("lets the owner withdraw while frozen", async () => {
    await chain.ok(owner, [getFreezeInstruction({ signer: owner, vault })]);
    const ownerToken = await chain.ata(owner, mint, owner.address);
    await chain.ok(owner, [await getWithdrawInstructionAsync({ owner, mint, ownerToken, amount: 30n * USDC })]);
    expect(chain.balance(ownerToken)).toBe(30n * USDC);
  });

  it("refuses a payee its guard flagged, for every vault that guard protects, until the guard withdraws it", async () => {
    // A second owner whose vault the same Wardy Agent guards.
    const neighbour = await chain.user();
    await chain.ok(neighbour, [await getInitVaultInstructionAsync({ owner: neighbour, mint, guard: guard.address, perPaymentCap: 10n * USDC, dailyCap: 10n * USDC })]);
    const [neighbourVault] = await findVaultPda({ owner: neighbour.address });
    const [neighbourToken] = await findAssociatedTokenPda({ mint, owner: neighbourVault, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    await chain.ok(owner, [getMintToInstruction({ mint, token: neighbourToken, mintAuthority: owner, amount: 10n * USDC })]);
    const scammer = await chain.user();
    const scamToken = await chain.ata(owner, mint, scammer.address);

    // One detector family isn't enough evidence to publish.
    const flag = (families: number) => getFlagPayeeInstructionAsync({ reporter: guard, reporterVault: vault, payee: scammer.address, families, ownerConfirmed: false, evidenceHash: hash(9) });
    expect(await chain.send(guard, [await flag(0b1)])).toBe("NotEnoughEvidence");
    await chain.ok(guard, [await flag(0b101)]);

    const [scamFlag] = await findFlagPda({ reporter: guard.address, payee: scammer.address });
    expect(await pay(guard, 1n * USDC, 1, scamToken)).toBe("PayeeFlagged");
    expect(await pay(guard, 1n * USDC, 2, scamToken, neighbourVault)).toBe("PayeeFlagged");
    // Someone else can't withdraw the report.
    expect(await chain.send(agentLike, [getRevokeFlagInstruction({ reporter: agentLike, flag: scamFlag })])).not.toBeNull();
    await chain.ok(guard, [getRevokeFlagInstruction({ reporter: guard, flag: scamFlag })]);
    expect(chain.svm.getAccount(scamFlag).exists).toBe(false);
    expect(await pay(guard, 1n * USDC, 1, scamToken)).toBeNull();
    // Withdrawn isn't forever: if the payee turns bad again, it can be flagged again.
    await chain.ok(guard, [await flag(0b11)]);
    expect(await pay(guard, 1n * USDC, 3, scamToken)).toBe("PayeeFlagged");
  });

  it("ignores a stranger's flag: a throwaway vault can't block an honest payee", async () => {
    const stranger = await chain.user();
    await chain.ok(stranger, [await getInitVaultInstructionAsync({ owner: stranger, mint, guard: stranger.address, perPaymentCap: 1n, dailyCap: 1n })]);
    const [strangerVault] = await findVaultPda({ owner: stranger.address });
    await chain.ok(stranger, [await getFlagPayeeInstructionAsync({ reporter: stranger, reporterVault: strangerVault, payee: shop.address, families: 0, ownerConfirmed: true, evidenceHash: hash(1) })]);
    expect(await pay(guard, 1n * USDC, 1)).toBeNull();
    expect(chain.balance(shopToken)).toBe(1n * USDC);
    // Passing the stranger's flag in place of the guard's is refused: the address must be the guard's.
    const [strangerFlag] = await findFlagPda({ reporter: stranger.address, payee: shop.address });
    const wrongFlag = await getPayInstructionAsync({ guard, vault, mint, payeeToken: shopToken, flag: strangerFlag, amount: 1n, invoiceHash: hash(2), verdictHash: hash(200) });
    expect(await chain.send(guard, [wrongFlag])).toBe("ConstraintSeeds");
  });

  it("can't be squatted: a scammer who flags and withdraws their own address first doesn't stop the guard's flag", async () => {
    const scammer = await chain.user();
    await chain.ok(scammer, [await getInitVaultInstructionAsync({ owner: scammer, mint, guard: scammer.address, perPaymentCap: 1n, dailyCap: 1n })]);
    const [scamVault] = await findVaultPda({ owner: scammer.address });
    await chain.ok(scammer, [await getFlagPayeeInstructionAsync({ reporter: scammer, reporterVault: scamVault, payee: scammer.address, families: 0, ownerConfirmed: true, evidenceHash: hash(1) })]);
    await chain.ok(scammer, [getRevokeFlagInstruction({ reporter: scammer, flag: (await findFlagPda({ reporter: scammer.address, payee: scammer.address }))[0] })]);
    await chain.ok(guard, [await getFlagPayeeInstructionAsync({ reporter: guard, reporterVault: vault, payee: scammer.address, families: 0b11, ownerConfirmed: true, evidenceHash: hash(2) })]);
    expect(await pay(guard, 1n * USDC, 3, await chain.ata(owner, mint, scammer.address))).toBe("PayeeFlagged");
  });

  it("refuses a report from someone who runs no vault", async () => {
    const stranger = await chain.user();
    const [ourVault] = await findVaultPda({ owner: owner.address });
    expect(
      await chain.send(stranger, [
        await getFlagPayeeInstructionAsync({ reporter: stranger, reporterVault: ourVault, payee: shop.address, families: 0b11, ownerConfirmed: false, evidenceHash: hash(1) }),
      ]),
    ).toBe("NotOwnerOrGuard");
  });

  it("lets the owner pay a held payment over the cap, still only once per invoice", async () => {
    const ix = async () =>
      getOwnerPayInstructionAsync({ owner, mint, payeeToken: shopToken, amount: 40n * USDC, invoiceHash: hash(5), verdictHash: hash(6) });
    await chain.ok(owner, [await ix()]);
    expect(chain.balance(shopToken)).toBe(40n * USDC);
    expect(await chain.send(owner, [await ix()])).toBe("AlreadyInUse");
    expect(await chain.send(guard, [await getOwnerPayInstructionAsync({ owner: guard, mint, payeeToken: shopToken, amount: 1n, invoiceHash: hash(8), verdictHash: hash(6) })])).not.toBeNull();
  });

  it("anchors a network root whose count can only grow", async () => {
    await chain.ok(guard, [await getInitRootInstructionAsync({ reporter: guard, root: hash(1), count: 3n })]);
    await chain.ok(guard, [await getUpdateRootInstructionAsync({ reporter: guard, root: hash(2), count: 4n })]);
    expect(await chain.send(guard, [await getUpdateRootInstructionAsync({ reporter: guard, root: hash(3), count: 2n })])).toBe("CountShrank");
  });

  describe("locked", () => {
    let recovery: KeyPairSigner;
    let recoveryToken: Address;
    let attacker: KeyPairSigner;
    let attackerToken: Address;
    const lock = async () => chain.ok(owner, [await getLockPolicyInstructionAsync({ owner, vault, recovery: recovery.address })]);
    const setPolicy = async (signer: KeyPairSigner, newGuard: Address, perPaymentCap: bigint, dailyCap: bigint) =>
      chain.send(signer, [await getSetPolicyInstructionAsync({ owner: signer, guard: newGuard, perPaymentCap, dailyCap })]);
    const ownerPay = async (amount: bigint, invoice: number, payeeToken = shopToken) =>
      chain.send(owner, [await getOwnerPayInstructionAsync({ owner, mint, payeeToken, amount, invoiceHash: hash(invoice), verdictHash: hash(201) })]);
    const withdraw = async (to: Address, amount = 1n * USDC) => chain.send(owner, [await getWithdrawInstructionAsync({ owner, mint, ownerToken: to, amount })]);

    beforeEach(async () => {
      recovery = await chain.user();
      attacker = await chain.user();
      recoveryToken = await chain.ata(owner, mint, recovery.address);
      attackerToken = await chain.ata(owner, mint, attacker.address);
    });

    it("before the lock, a withdrawal still goes only to the owner's own account", async () => {
      expect(await withdraw(attackerToken)).toBe("NotOwner");
      expect(await withdraw(recoveryToken)).toBe("NotOwner");
      expect(await withdraw(await chain.ata(owner, mint, owner.address))).toBeNull();
    });

    it("can't be locked by anyone but the owner", async () => {
      // Someone else's lock for this vault: the vault must be theirs, so it's refused.
      expect(await chain.send(attacker, [await getLockPolicyInstructionAsync({ owner: attacker, vault, recovery: attacker.address })])).not.toBeNull();
      expect(chain.svm.getAccount((await findLockPda({ vault }))[0]).exists).toBe(false);
    });

    it("can't be undone or re-locked with a different recovery wallet", async () => {
      await lock();
      expect(await chain.send(owner, [await getLockPolicyInstructionAsync({ owner, vault, recovery: attacker.address })])).toBe("AlreadyInUse");
      expect(await withdraw(attackerToken)).toBe("NotRecovery");
    });

    it("refuses an empty recovery wallet", async () => {
      expect(await chain.send(owner, [await getLockPolicyInstructionAsync({ owner, vault, recovery: "11111111111111111111111111111111" as Address })])).toBe("BadRecovery");
    });

    it("works even if someone sent lamports to the lock address first", async () => {
      const [lockAddress] = await findLockPda({ vault });
      await chain.ok(attacker, [getTransferSolInstruction({ source: attacker, destination: lockAddress, amount: 1_000_000n })]);
      await lock();
      expect(await setPolicy(owner, guard.address, 20n * USDC, 50n * USDC)).toBe("PolicyLocked");
    });

    it("only gets stricter: caps can go down, never up, and the guard can't change", async () => {
      await lock();
      expect(await setPolicy(owner, guard.address, 11n * USDC, 25n * USDC)).toBe("PolicyLocked");
      expect(await setPolicy(owner, guard.address, 10n * USDC, 26n * USDC)).toBe("PolicyLocked");
      expect(await setPolicy(owner, attacker.address, 10n * USDC, 25n * USDC)).toBe("PolicyLocked");
      expect(await setPolicy(owner, guard.address, 5n * USDC, 12n * USDC)).toBeNull();
      expect(await setPolicy(owner, guard.address, 10n * USDC, 25n * USDC)).toBe("PolicyLocked");
      expect(await pay(guard, 6n * USDC, 1)).toBe("OverPerPaymentCap");
    });

    it("holds the owner's own payments to the caps, so a stolen owner key can't drain it", async () => {
      await lock();
      expect(await ownerPay(11n * USDC, 1, attackerToken)).toBe("OverPerPaymentCap");
      expect(await ownerPay(10n * USDC, 2, attackerToken)).toBeNull();
      expect(await ownerPay(10n * USDC, 3, attackerToken)).toBeNull();
      expect(await ownerPay(10n * USDC, 4, attackerToken)).toBe("OverDailyCap");
      // The guard's and the owner's payments share one daily cap.
      expect(await pay(guard, 6n * USDC, 5)).toBe("OverDailyCap");
      expect(chain.balance(attackerToken)).toBe(20n * USDC);
    });

    it("withdraws only to the recovery wallet, even while frozen", async () => {
      await lock();
      await chain.ok(owner, [getFreezeInstruction({ signer: owner, vault })]);
      expect(await withdraw(attackerToken, 50n * USDC)).toBe("NotRecovery");
      expect(await withdraw(await chain.ata(owner, mint, owner.address), 50n * USDC)).toBe("NotRecovery");
      expect(await withdraw(recoveryToken, 50n * USDC)).toBeNull();
      expect(chain.balance(recoveryToken)).toBe(50n * USDC);
    });

    it("can't be hidden: passing another account where the lock goes is refused", async () => {
      await lock();
      const decoy = await chain.user();
      const ix = await getSetPolicyInstructionAsync({ owner, guard: guard.address, perPaymentCap: 50n * USDC, dailyCap: 90n * USDC, lock: decoy.address });
      expect(await chain.send(owner, [ix])).toBe("ConstraintSeeds");
      const wd = await getWithdrawInstructionAsync({ owner, mint, ownerToken: attackerToken, amount: 1n, lock: decoy.address });
      expect(await chain.send(owner, [wd])).toBe("ConstraintSeeds");
      const op = await getOwnerPayInstructionAsync({ owner, mint, payeeToken: attackerToken, amount: 50n * USDC, invoiceHash: hash(9), verdictHash: hash(9), lock: decoy.address });
      expect(await chain.send(owner, [op])).toBe("ConstraintSeeds");
    });
  });

  describe("attacks on the guard's payment", () => {
    it("can't hide a flag by passing another account in its place", async () => {
      const ix = await getPayInstructionAsync({ guard, vault, mint, payeeToken: shopToken, flag: (await chain.user()).address, amount: 1n, invoiceHash: hash(1), verdictHash: hash(1) });
      expect(await chain.send(guard, [ix])).toBe("ConstraintSeeds");
    });

    it("can't pay from another owner's vault, even as its own guard elsewhere", async () => {
      const thief = await chain.user();
      const [thiefVault] = await findVaultPda({ owner: thief.address });
      await chain.ok(thief, [await getInitVaultInstructionAsync({ owner: thief, mint, guard: thief.address, perPaymentCap: 1000n * USDC, dailyCap: 1000n * USDC })]);
      // The thief guards their own vault but names the victim's token account as the source.
      const ix = await getPayInstructionAsync({ guard: thief, vault: thiefVault, mint, vaultToken, payeeToken: shopToken, flag: await flagFor(shopToken), amount: 1n * USDC, invoiceHash: hash(1), verdictHash: hash(1) });
      expect(await chain.send(thief, [ix])).not.toBeNull();
      expect(chain.balance(vaultToken)).toBe(100n * USDC);
    });

    it("can't pay in a fake token, or into an account of another mint", async () => {
      const fakeMint = await chain.mint(owner);
      const fakeShop = await chain.ata(owner, fakeMint, shop.address);
      expect(await pay(guard, 1n * USDC, 1, fakeShop)).not.toBeNull();
      expect(chain.balance(vaultToken)).toBe(100n * USDC);
    });

    it("can't overflow the daily total with a huge amount", async () => {
      expect(await pay(guard, 2n ** 64n - 1n, 1)).toBe("OverPerPaymentCap");
      expect(await pay(guard, 0n, 2)).toBe("ZeroAmount");
    });
  });
});
