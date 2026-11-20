// The vault program itself, run in LiteSVM (an in-memory Solana). It runs a fresh `anchor build` if there is one, and
// otherwise the committed binary, which is byte-for-byte the one deployed on devnet (see README).
import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";
import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  generateKeyPairSigner,
  lamports,
  pipe,
  setTransactionMessageFeePayerSigner,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import { getCreateAccountInstruction } from "@solana-program/system";
import {
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getInitializeMint2Instruction,
  getMintSize,
  getMintToInstruction,
  getTokenDecoder,
} from "@solana-program/token";
import {
  WARDY_VAULT_PROGRAM_ADDRESS,
  findVaultPda,
  getFlagPayeeInstructionAsync,
  getFreezeInstruction,
  getInitRootInstructionAsync,
  getInitVaultInstructionAsync,
  getOwnerPayInstructionAsync,
  getPayInstructionAsync,
  getRevokeFlagInstruction,
  findFlagPda,
  getUnfreezeInstructionAsync,
  getUpdateRootInstructionAsync,
  getVaultDecoder,
  getWithdrawInstructionAsync,
} from "../src/solana/vault/index.js";

const SO = existsSync("target/deploy/wardy_vault.so") ? "target/deploy/wardy_vault.so" : "programs/wardy_vault/deployed/wardy_vault.so";
const USDC = 1_000_000n; // 6 decimals

const hash = (n: number) => new Uint8Array(32).fill(n);

function decodeVault(chain: Chain, vault: Address) {
  const account = chain.svm.getAccount(vault);
  if (!account.exists) throw new Error("no vault");
  return getVaultDecoder().decode(account.data);
}

class Chain {
  svm = new LiteSVM();
  constructor() {
    this.svm.addProgramFromFile(WARDY_VAULT_PROGRAM_ADDRESS, SO);
  }

  async user(): Promise<KeyPairSigner> {
    const signer = await generateKeyPairSigner();
    this.svm.airdrop(signer.address, lamports(10_000_000_000n));
    return signer;
  }

  /** Sends one transaction. Returns the program's error name, or null on success. */
  async send(payer: KeyPairSigner, instructions: Instruction[]): Promise<string | null> {
    this.svm.expireBlockhash();
    const tx = await pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) => this.svm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
      (m) => appendTransactionMessageInstructions(instructions, m),
      (m) => signTransactionMessageWithSigners(m),
    );
    const result = this.svm.sendTransaction(tx);
    if (!(result instanceof FailedTransactionMetadata)) return null;
    const logs = result.meta().logs().join("\n");
    return /Error Code: (\w+)/.exec(logs)?.[1] ?? (/already in use/.test(logs) ? "AlreadyInUse" : logs || String(result.err()));
  }

  async mint(authority: KeyPairSigner): Promise<Address> {
    const mint = await generateKeyPairSigner();
    const space = BigInt(getMintSize());
    const rent = this.svm.minimumBalanceForRentExemption(space);
    await this.ok(authority, [
      getCreateAccountInstruction({ payer: authority, newAccount: mint, lamports: rent, space, programAddress: TOKEN_PROGRAM_ADDRESS }),
      getInitializeMint2Instruction({ mint: mint.address, decimals: 6, mintAuthority: authority.address }),
    ]);
    return mint.address;
  }

  async ata(payer: KeyPairSigner, mint: Address, owner: Address): Promise<Address> {
    const [ata] = await findAssociatedTokenPda({ mint, owner, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    await this.ok(payer, [getCreateAssociatedTokenIdempotentInstruction({ payer, ata, owner, mint })]);
    return ata;
  }

  async ok(payer: KeyPairSigner, instructions: Instruction[]) {
    const error = await this.send(payer, instructions);
    if (error) throw new Error(error);
  }

  balance(tokenAccount: Address): bigint {
    const account = this.svm.getAccount(tokenAccount);
    if (!account.exists) return 0n;
    return getTokenDecoder().decode(account.data).amount;
  }

  setDay(day: bigint) {
    const clock = this.svm.getClock();
    clock.unixTimestamp = day * 86_400n + 100n;
    this.svm.setClock(clock);
  }
}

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

  const pay = async (signer: KeyPairSigner, amount: bigint, invoice: number, payeeToken = shopToken) =>
    chain.send(signer, [
      await getPayInstructionAsync({
        guard: signer,
        vault,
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
    return (await findFlagPda({ payee: getTokenDecoder().decode(account.data).owner }))[0];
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

  it("refuses a payee flagged in the Wardy Network, for every vault, until the reporter revokes", async () => {
    // A second owner, with their own vault, caught the scam and reported it.
    const reporter = await chain.user();
    await chain.ok(reporter, [
      await getInitVaultInstructionAsync({ owner: reporter, mint, guard: reporter.address, perPaymentCap: 1n, dailyCap: 1n }),
    ]);
    const scammer = await chain.user();
    const scamToken = await chain.ata(owner, mint, scammer.address);
    const [reporterVault] = await findVaultPda({ owner: reporter.address });

    // One detector family isn't enough evidence to publish.
    expect(
      await chain.send(reporter, [
        await getFlagPayeeInstructionAsync({ reporter, reporterVault, payee: scammer.address, families: 0b1, ownerConfirmed: false, evidenceHash: hash(9) }),
      ]),
    ).toBe("NotEnoughEvidence");
    await chain.ok(reporter, [
      await getFlagPayeeInstructionAsync({ reporter, reporterVault, payee: scammer.address, families: 0b101, ownerConfirmed: false, evidenceHash: hash(9) }),
    ]);

    const [scamFlag] = await findFlagPda({ payee: scammer.address });
    expect(await pay(guard, 1n * USDC, 1, scamToken)).toBe("PayeeFlagged");
    // Someone else can't withdraw the report.
    expect(await chain.send(agentLike, [getRevokeFlagInstruction({ reporter: agentLike, flag: scamFlag })])).not.toBeNull();
    await chain.ok(reporter, [getRevokeFlagInstruction({ reporter, flag: scamFlag })]);
    expect(await pay(guard, 1n * USDC, 1, scamToken)).toBeNull();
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
});
