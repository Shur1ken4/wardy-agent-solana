// A tiny in-memory Solana (LiteSVM) with the vault program loaded, shared by the program's tests.
import { existsSync } from "node:fs";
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
  getTokenDecoder,
} from "@solana-program/token";
import { WARDY_VAULT_PROGRAM_ADDRESS, getVaultDecoder } from "../../src/solana/vault/index.js";

// A fresh local build if there is one, otherwise the committed build of the current source (sBPF v3, made with
// `npm run program:build`).
export const SO = existsSync("target/deploy/wardy_vault.so") ? "target/deploy/wardy_vault.so" : "programs/wardy_vault/release/wardy_vault.so";
export const USDC = 1_000_000n; // 6 decimals

export const hash = (n: number) => new Uint8Array(32).fill(n);

export function decodeVault(chain: Chain, vault: Address) {
  const account = chain.svm.getAccount(vault);
  if (!account.exists) throw new Error("no vault");
  return getVaultDecoder().decode(account.data);
}

export class Chain {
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

