// Custody through the Wardy Agent vault program. Wardy Agent holds only the guard key: it can ask the vault to pay,
// and the program still checks the owner's caps, the Wardy Network flag on the payee, the freeze, and that this
// invoice hasn't been paid before. The worker agent holds nothing.
import { createHash } from "node:crypto";
import { type Address, address, type KeyPairSigner } from "@solana/kit";
import { findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { type CustodyProvider, type CustodyResult, type CustodyTransfer, invoiceKey, isValidSolanaAddress, mintOf } from "@wardy-agent/core";
import { toAtomic } from "../amount.js";
import { type Cluster, connect, explorerTx, LandedRefusal, NotSentError, programErrorName, type SolanaConnection } from "../solana/client.js";
import { readFlag } from "../solana/network.js";
import { fetchMaybeReceipt, fetchMaybeVault, findFlagPda, findReceiptPda, findVaultPda, getPayInstructionAsync } from "../solana/vault/index.js";

export interface SolanaVaultOptions {
  rpcUrl: string;
  cluster: Cluster;
  guard: KeyPairSigner;
  /** The owner's wallet. The vault's address comes from it. */
  owner: string;
  /** For tests. */
  connection?: SolanaConnection;
  /** Off only to show the program refusing on its own, as the devnet loop does. */
  checkFlagFirst?: boolean;
  /**
   * Devnet demo only: send even what the program will refuse (a repeated invoice, an amount over the cap), so the
   * refusal lands on chain as a public failed transaction. Nothing moves; the guard pays the fee.
   */
  landRefusals?: boolean;
}

const sha256 = (text: string) => new Uint8Array(createHash("sha256").update(text).digest());
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, index) => byte === b[index]);

/** One receipt per invoice of a payee. Without an invoice number, one per request, so a retry can't pay twice. */
export function receiptKey(transfer: Pick<CustodyTransfer, "to" | "invoiceId" | "idempotencyKey">): Uint8Array {
  // The invoice number as the duplicate check reads it, so a re-spelt number can't get a second receipt either.
  return transfer.invoiceId ? sha256(`invoice:${transfer.to}:${invoiceKey(transfer.invoiceId)}`) : sha256(`request:${transfer.idempotencyKey}`);
}

export class SolanaVaultCustody implements CustodyProvider {
  readonly name = "solana-vault";
  private readonly connection: SolanaConnection;

  constructor(private readonly options: SolanaVaultOptions) {
    this.connection = options.connection ?? connect(options.rpcUrl);
  }

  /** A new owner's vault, after their phone made one. The guard stays the same. */
  setOwner(owner: string): void {
    this.options.owner = owner;
  }

  async vaultAddress(): Promise<Address> {
    return (await findVaultPda({ owner: address(this.options.owner) }))[0];
  }

  async transfer(request: CustodyTransfer): Promise<CustodyResult> {
    try {
      return await this.attempt(request);
    } catch {
      // Only reads happen before the send, and the send itself never throws: so nothing was sent.
      return { status: "failed", provider: this.name, failureCode: "rpc_unavailable" };
    }
  }

  private async attempt(request: CustodyTransfer): Promise<CustodyResult> {
    const failed = (failureCode: string): CustodyResult => ({ status: "failed", provider: this.name, failureCode });
    const mint = mintOf(request.asset);
    if (!mint || !isValidSolanaAddress(request.to)) return failed("not_a_solana_payment");

    const { rpc } = this.connection;
    const vault = await this.vaultAddress();
    const state = await fetchMaybeVault(rpc, vault);
    if (!state.exists) return failed("no_vault");
    if (state.data.mint !== mint) return failed("vault_holds_another_token");

    const invoiceHash = receiptKey(request);
    const requestHash = sha256(`request:${request.idempotencyKey}`);
    const [receipt] = await findReceiptPda({ vault, invoiceHash });
    const existing = await fetchMaybeReceipt(rpc, receipt);
    if (existing.exists) {
      // Our own earlier attempt that went through: report it, and pay nothing.
      if (sameBytes(new Uint8Array(existing.data.verdictHash), requestHash)) {
        return { status: "executed", provider: this.name, reference: receipt };
      }
      if (!this.options.landRefusals) return failed("invoice_already_paid");
    }

    // The program would refuse anyway; asking first gives the owner a plain reason instead of a failed transaction.
    if (this.options.checkFlagFirst !== false) {
      const flag = await readFlag(this.connection, request.to, state.data.guard);
      if (flag && !flag.revoked) return failed("payee_flagged_on_chain");
    }

    const decimals = 6;
    let amount: bigint;
    try {
      amount = toAtomic(request.amount, decimals);
    } catch {
      return failed("bad_amount");
    }
    const payee = address(request.to);
    const mintAddress = address(mint);
    const [payeeToken] = await findAssociatedTokenPda({ mint: mintAddress, owner: payee, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    const instructions = [
      getCreateAssociatedTokenIdempotentInstruction({ payer: this.options.guard, ata: payeeToken, owner: payee, mint: mintAddress }),
      await getPayInstructionAsync({
        guard: this.options.guard,
        vault,
        mint: mintAddress,
        payeeToken,
        flag: (await findFlagPda({ reporter: state.data.guard, payee }))[0],
        amount,
        invoiceHash,
        verdictHash: requestHash,
      }),
    ];

    try {
      const signature = await this.connection.send(this.options.guard, instructions, { landRefusals: this.options.landRefusals === true });
      return { status: "executed", provider: this.name, txHash: signature, reference: explorerTx(signature, this.options.cluster) };
    } catch (error) {
      // A program error means the whole transaction was rolled back: provably nothing moved.
      const name = programErrorName(error);
      if (error instanceof LandedRefusal) {
        const code = name === "AlreadyInUse" ? "invoice_already_paid" : name ? `vault_${name}` : "vault_refused";
        return { status: "failed", provider: this.name, failureCode: code, txHash: error.signature, reference: explorerTx(error.signature, this.options.cluster) };
      }
      if (name) return failed(name === "AlreadyInUse" ? "invoice_already_paid" : `vault_${name}`);
      if (error instanceof NotSentError) return failed(error.reason);
      // Anything else (a timeout, a dropped connection) may have landed. Never call that a failure.
      return { status: "uncertain", provider: this.name, failureCode: "no_confirmation" };
    }
  }

  /** What the vault holds, in dollars: the demo token is a dollar. */
  async balanceUsd(): Promise<number> {
    const vault = await this.vaultAddress();
    const state = await fetchMaybeVault(this.connection.rpc, vault);
    if (!state.exists) return 0;
    const [vaultToken] = await findAssociatedTokenPda({ mint: state.data.mint, owner: vault, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    const { value } = await this.connection.rpc.getTokenAccountBalance(vaultToken).send();
    return Number(value.uiAmountString ?? "0");
  }
}
