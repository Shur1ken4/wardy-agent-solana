// Fuzz test for the vault program. Thousands of random actions (payments by the guard, a stranger and the owner,
// policy changes, freezes, the lock, withdrawals, flags, new days) run against the real program in LiteSVM and, side
// by side, against a plain model of the rules written from the README. After every action the program must have
// said yes or no exactly as the model did, and the money must match to the last unit. Seeded, so a failure replays.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Address, KeyPairSigner } from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, getMintToInstruction } from "@solana-program/token";
import {
  findFlagPda,
  findVaultPda,
  getFlagPayeeInstructionAsync,
  getFreezeInstruction,
  getInitVaultInstructionAsync,
  getLockPolicyInstructionAsync,
  getOwnerPayInstructionAsync,
  getPayInstructionAsync,
  getSetPolicyInstructionAsync,
  getUnfreezeInstructionAsync,
  getWithdrawInstructionAsync,
} from "../src/solana/vault/index.js";
import { Chain, SO, USDC, decodeVault, hash } from "./support/vaultChain.js";

const SEEDS = [1, 2, 3, 4, 5, 6];
const STEPS = 500;
const START = 1_000n * USDC;
/** Every refusal the program can give in these actions. All of them must happen somewhere across the seeds. */
const MUST_SEE = ["NotGuard", "Frozen", "OverPerPaymentCap", "OverDailyCap", "PayeeFlagged", "AlreadyInUse", "ZeroAmount", "PolicyLocked", "NotRecovery", "NotOwner", "NotOwnerOrGuard", "BadCaps"];
const seenErrors = new Set<string>();

/** A small, fast, seeded random source (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T };
}

interface Model {
  guard: Address;
  perPaymentCap: bigint;
  dailyCap: bigint;
  spentToday: bigint;
  day: bigint;
  frozen: boolean;
  recovery: Address | null;
  balance: bigint;
  invoices: Set<number>;
  flags: Set<string>;
}

/** A distinct 32-byte invoice hash for each invoice number (the shared `hash` helper only covers 0-255). */
const invoiceHash = (invoice: number) => {
  const bytes = new Uint8Array(32);
  new DataView(bytes.buffer).setUint32(0, invoice);
  return bytes;
};

async function run(seed: number) {
  const rng = random(seed);
  const chain = new Chain();
  let day = 20_000n;
  chain.setDay(day);
  const owner = await chain.user();
  const guardA = await chain.user();
  const guardB = await chain.user();
  const stranger = await chain.user();
  const recovery = await chain.user();
  const shop = await chain.user();
  const attacker = await chain.user();
  const mint = await chain.mint(owner);
  const [vault] = await findVaultPda({ owner: owner.address });
  await chain.ok(owner, [await getInitVaultInstructionAsync({ owner, mint, guard: guardA.address, perPaymentCap: 10n * USDC, dailyCap: 25n * USDC })]);
  const [vaultToken] = await findAssociatedTokenPda({ mint, owner: vault, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  await chain.ok(owner, [getMintToInstruction({ mint, token: vaultToken, mintAuthority: owner, amount: START })]);
  const token = {
    shop: await chain.ata(owner, mint, shop.address),
    attacker: await chain.ata(owner, mint, attacker.address),
    owner: await chain.ata(owner, mint, owner.address),
    recovery: await chain.ata(owner, mint, recovery.address),
  };
  const walletOf: Record<string, Address> = { [token.shop]: shop.address, [token.attacker]: attacker.address, [token.owner]: owner.address, [token.recovery]: recovery.address };
  const signers: Record<string, KeyPairSigner> = { [guardA.address]: guardA, [guardB.address]: guardB };

  const m: Model = { guard: guardA.address, perPaymentCap: 10n * USDC, dailyCap: 25n * USDC, spentToday: 0n, day, frozen: false, recovery: null, balance: START, invoices: new Set(), flags: new Set() };
  const amounts = [0n, 1n, 5n * USDC, 9n * USDC, 10n * USDC, 10n * USDC + 1n, 15n * USDC, 25n * USDC, 26n * USDC, 400n * USDC, 2n ** 64n - 1n];
  const capChoices = [1n * USDC, 5n * USDC, 10n * USDC, 20n * USDC, 50n * USDC];
  const counts: Record<string, number> = {};
  const log: string[] = [];

  /** Counts a payment against the caps in the model, as the program does. False if it's over either one. */
  const fitsCaps = (amount: bigint) => {
    const spent = m.day === day ? m.spentToday : 0n;
    return amount <= m.perPaymentCap && spent + amount <= m.dailyCap;
  };
  const spend = (amount: bigint) => {
    if (m.day !== day) {
      m.day = day;
      m.spentToday = 0n;
    }
    m.spentToday += amount;
  };

  for (let step = 0; step < STEPS; step++) {
    // Weighted so payments often reach the caps within a day: freezes, flags and new days are rarer than payments.
    const action = rng.pick([
      ...Array(10).fill("pay"),
      "strangerPay",
      "ownerPay",
      "ownerPay",
      "setPolicy",
      "freeze",
      "unfreeze",
      "unfreeze",
      "unfreeze",
      "lock",
      "withdraw",
      "flag",
      "newDay",
    ] as const);
    let expected = false;
    let sent: string | null = null;
    let detail = "";
    switch (action) {
      case "pay":
      case "strangerPay": {
        const signer = action === "pay" ? rng.pick([guardA, guardB]) : stranger;
        const payeeToken = rng.next() < 0.75 ? token.shop : token.attacker;
        const amount = rng.pick(amounts);
        const invoice = Math.floor(rng.next() * 400);
        const flagged = m.flags.has(`${m.guard}:${walletOf[payeeToken]}`);
        expected = signer.address === m.guard && amount > 0n && !m.frozen && !flagged && fitsCaps(amount) && !m.invoices.has(invoice) && amount <= m.balance;
        const [flag] = await findFlagPda({ reporter: m.guard, payee: walletOf[payeeToken] as Address });
        sent = await chain.send(signer, [await getPayInstructionAsync({ guard: signer, vault, mint, payeeToken, flag, amount, invoiceHash: invoiceHash(invoice), verdictHash: hash(1) })]);
        if (expected) {
          spend(amount);
          m.balance -= amount;
          m.invoices.add(invoice);
        }
        detail = `${signer === stranger ? "stranger" : signer === guardA ? "guardA" : "guardB"} ${amount} inv${invoice}`;
        break;
      }
      case "ownerPay": {
        const amount = rng.pick(amounts);
        const invoice = Math.floor(rng.next() * 400);
        const payeeToken = rng.pick([token.shop, token.attacker]);
        expected = amount > 0n && !m.frozen && !m.invoices.has(invoice) && (m.recovery === null || fitsCaps(amount)) && amount <= m.balance;
        sent = await chain.send(owner, [await getOwnerPayInstructionAsync({ owner, mint, payeeToken, amount, invoiceHash: invoiceHash(invoice), verdictHash: hash(2) })]);
        if (expected) {
          if (m.recovery !== null) spend(amount);
          m.balance -= amount;
          m.invoices.add(invoice);
        }
        detail = `${amount} inv${invoice}`;
        break;
      }
      case "setPolicy": {
        const signer = rng.next() < 0.85 ? owner : stranger;
        const guard = rng.pick([guardA.address, guardB.address]);
        const perPaymentCap = rng.pick([0n, ...capChoices]);
        const dailyCap = rng.pick(capChoices);
        const sane = perPaymentCap > 0n && dailyCap >= perPaymentCap;
        const stricter = guard === m.guard && perPaymentCap <= m.perPaymentCap && dailyCap <= m.dailyCap;
        expected = signer === owner && sane && (m.recovery === null || stricter);
        sent = await chain.send(signer, [await getSetPolicyInstructionAsync({ owner: signer, guard, perPaymentCap, dailyCap })]);
        if (expected) Object.assign(m, { guard, perPaymentCap, dailyCap });
        detail = `${signer === owner ? "owner" : "stranger"} ${perPaymentCap}/${dailyCap}`;
        break;
      }
      case "freeze": {
        const signer = rng.pick([owner, guardA, guardB, stranger]);
        expected = signer === owner || signer.address === m.guard;
        sent = await chain.send(signer, [getFreezeInstruction({ signer, vault })]);
        if (expected) m.frozen = true;
        break;
      }
      case "unfreeze": {
        const signer = rng.next() < 0.7 ? owner : rng.pick([guardA, stranger]);
        expected = signer === owner;
        sent = await chain.send(signer, [await getUnfreezeInstructionAsync({ owner: signer, vault })]);
        if (expected) m.frozen = false;
        break;
      }
      case "lock": {
        if (rng.next() < 0.6) continue; // Most runs spend a while unlocked first.
        const signer = rng.next() < 0.8 ? owner : stranger;
        const to = rng.next() < 0.8 ? recovery.address : attacker.address;
        expected = signer === owner && m.recovery === null;
        sent = await chain.send(signer, [await getLockPolicyInstructionAsync({ owner: signer, vault, recovery: to })]);
        if (expected) m.recovery = to;
        detail = `${signer === owner ? "owner" : "stranger"} to ${to === recovery.address ? "recovery" : "attacker"}`;
        break;
      }
      case "withdraw": {
        const to = rng.pick([token.owner, token.recovery, token.attacker]);
        const amount = rng.pick([1n, 3n * USDC, 50n * USDC]);
        const allowed = m.recovery === null ? walletOf[to] === owner.address : walletOf[to] === m.recovery;
        expected = allowed && amount <= m.balance;
        sent = await chain.send(owner, [await getWithdrawInstructionAsync({ owner, mint, ownerToken: to, amount })]);
        if (expected) m.balance -= amount;
        detail = `to ${walletOf[to] === owner.address ? "owner" : walletOf[to] === recovery.address ? "recovery" : "attacker"}`;
        break;
      }
      case "flag": {
        const reporter = signers[m.guard] as KeyPairSigner;
        // Mostly the attacker: an honest shop flagged for good would leave nothing for the caps to be tested on.
        const payee = rng.next() < 0.85 ? attacker.address : shop.address;
        expected = !m.flags.has(`${m.guard}:${payee}`);
        sent = await chain.send(reporter, [await getFlagPayeeInstructionAsync({ reporter, reporterVault: vault, payee, families: 3, ownerConfirmed: false, evidenceHash: hash(3) })]);
        if (expected) m.flags.add(`${m.guard}:${payee}`);
        break;
      }
      case "newDay": {
        day += 1n;
        chain.setDay(day);
        continue;
      }
    }
    counts[`${action}:${expected ? "ok" : "refused"}`] = (counts[`${action}:${expected ? "ok" : "refused"}`] ?? 0) + 1;
    log.push(`${step} ${action} ${detail} -> ${sent ?? "ok"}`);
    if (sent) seenErrors.add(sent);
    const where = `seed ${seed}, step ${step}: ${action} ${detail}\n${log.slice(-6).join("\n")}`;
    expect(sent === null, where).toBe(expected);
    expect(chain.balance(vaultToken), where).toBe(m.balance);
    const state = decodeVault(chain, vault);
    expect(state.frozen, where).toBe(m.frozen);
    expect(state.perPaymentCap, where).toBe(m.perPaymentCap);
    expect(state.dailyCap, where).toBe(m.dailyCap);
    expect(state.guard, where).toBe(m.guard);
    expect([state.day, state.spentToday], where).toEqual([m.day, m.spentToday]);
  }
  // Money is never created or lost: what left the vault is exactly what arrived somewhere.
  const out = [token.shop, token.attacker, token.owner, token.recovery].reduce((sum, t) => sum + chain.balance(t), 0n);
  expect(out + chain.balance(vaultToken)).toBe(START);
  return counts;
}

describe.skipIf(!existsSync(SO))("wardy_vault program, fuzzed against a model of its rules", () => {
  it.each(SEEDS)("seed %i: every random action gets the answer the rules give, and no money appears or vanishes", async (seed) => {
    const counts = await run(seed);
    // The run must really exercise both sides of the rules, not just refuse everything.
    const total = (suffix: string) => Object.entries(counts).filter(([key]) => key.endsWith(suffix)).reduce((sum, [, n]) => sum + n, 0);
    expect(total(":ok")).toBeGreaterThan(50);
    expect(total(":refused")).toBeGreaterThan(50);
  }, 120_000);

  it("reached every kind of refusal at least once, so no rule went untested", () => {
    expect(MUST_SEE.filter((name) => !seenErrors.has(name))).toEqual([]);
  });
});
