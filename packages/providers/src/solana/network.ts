// The Wardy Network on Solana. A published report also becomes a flag account at an address derived from the reporter
// and the payee. Every vault this reporter guards reads it before it pays; a flag from anyone else sits at another
// address, so a stranger can't block an honest payee, or reserve a scammer's address so it can never be flagged. The flag holds only a hash of the signed report and which kinds of evidence
// fired: never the invoice, the amount, or anyone's payment history.
import { createHash } from "node:crypto";
import { address, type KeyPairSigner } from "@solana/kit";
import { familyBits, isValidSolanaAddress, type NetworkReport } from "@wardy-agent/core";
import { type Cluster, connect, explorerTx, programErrorName, type SolanaConnection } from "./client.js";
import { fetchMaybeFlag, findFlagPda, findVaultPda, getFlagPayeeInstructionAsync, getRevokeFlagInstruction } from "./vault/index.js";

export interface FlagResult {
  status: "flagged" | "already_flagged" | "skipped" | "failed";
  txHash?: string;
  url?: string;
  reason?: string;
}

export interface OnChainFlag {
  payee: string;
  reporter: string;
  families: number;
  ownerConfirmed: boolean;
  revoked: boolean;
  createdAt: string;
}

export class SolanaNetworkPublisher {
  private readonly connection: SolanaConnection;

  constructor(
    private readonly options: { rpcUrl: string; cluster: Cluster; reporter: KeyPairSigner; vaultOwner: string; connection?: SolanaConnection },
  ) {
    this.connection = options.connection ?? connect(options.rpcUrl);
  }

  setVaultOwner(owner: string): void {
    this.options.vaultOwner = owner;
  }

  /** Publishes a report as an on-chain flag. Never throws: a failed flag leaves the signed off-chain report standing. */
  async flag(report: NetworkReport): Promise<FlagResult> {
    if (report.chain !== "solana" || !isValidSolanaAddress(report.payee)) return { status: "skipped", reason: "not a Solana payee" };
    if (report.seed) return { status: "skipped", reason: "seed reports stay off chain" };
    const families = familyBits(report.codes);
    const ownerConfirmed = report.ownerConfirmed === true;
    try {
      const payee = address(report.payee);
      const [flag] = await findFlagPda({ reporter: this.options.reporter.address, payee });
      if ((await fetchMaybeFlag(this.connection.rpc, flag)).exists) return { status: "already_flagged" };
      const [reporterVault] = await findVaultPda({ owner: address(this.options.vaultOwner) });
      const evidenceHash = new Uint8Array(createHash("sha256").update(report.merkleLeaf).digest());
      const instruction = await getFlagPayeeInstructionAsync({
        reporter: this.options.reporter,
        reporterVault,
        payee,
        families,
        ownerConfirmed,
        evidenceHash,
      });
      const signature = await this.connection.send(this.options.reporter, [instruction]);
      return { status: "flagged", txHash: signature, url: explorerTx(signature, this.options.cluster) };
    } catch (error) {
      return { status: "failed", reason: programErrorName(error) ?? (error as Error).message };
    }
  }

  async revoke(payeeAddress: string): Promise<FlagResult> {
    try {
      const [flag] = await findFlagPda({ reporter: this.options.reporter.address, payee: address(payeeAddress) });
      const signature = await this.connection.send(this.options.reporter, [getRevokeFlagInstruction({ reporter: this.options.reporter, flag })]);
      return { status: "flagged", txHash: signature, url: explorerTx(signature, this.options.cluster) };
    } catch (error) {
      return { status: "failed", reason: programErrorName(error) ?? (error as Error).message };
    }
  }
}

/**
 * Reads one reporter's flag on a payee: the vault's guard, the only reporter a vault listens to. Null when there's none,
 * or it was withdrawn (withdrawing closes the account).
 */
export async function readFlag(connection: Pick<SolanaConnection, "rpc">, payee: string, reporter: string): Promise<OnChainFlag | null> {
  if (!isValidSolanaAddress(payee) || !isValidSolanaAddress(reporter)) return null;
  const [flag] = await findFlagPda({ reporter: address(reporter), payee: address(payee) });
  const account = await fetchMaybeFlag(connection.rpc, flag);
  if (!account.exists) return null;
  return {
    payee,
    reporter: account.data.reporter,
    families: account.data.families,
    ownerConfirmed: account.data.ownerConfirmed,
    revoked: account.data.revoked,
    createdAt: new Date(Number(account.data.createdAt) * 1000).toISOString(),
  };
}
