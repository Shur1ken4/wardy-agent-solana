// The small amount of plumbing every Solana call here needs: an RPC, signing, sending and confirming. Plain Kit, so
// nothing hides what a transaction does.
import {
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getSignatureFromTransaction,
  type Instruction,
  type KeyPairSigner,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from "@solana/kit";

export type Cluster = "devnet" | "mainnet" | "localnet";

export const DEFAULT_RPC: Record<Cluster, string> = {
  devnet: "https://api.devnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
  localnet: "http://127.0.0.1:8899",
};

export function explorerTx(signature: string, cluster: Cluster): string {
  return `https://explorer.solana.com/tx/${signature}${cluster === "mainnet" ? "" : `?cluster=${cluster === "localnet" ? "custom" : cluster}`}`;
}

export function explorerAddress(address: string, cluster: Cluster): string {
  return `https://explorer.solana.com/address/${address}${cluster === "mainnet" ? "" : `?cluster=${cluster === "localnet" ? "custom" : cluster}`}`;
}

export function wsUrlFor(rpcUrl: string): string {
  return rpcUrl.replace(/^http/, "ws");
}

export interface SolanaConnection {
  rpc: ReturnType<typeof createSolanaRpc>;
  send(payer: KeyPairSigner, instructions: Instruction[]): Promise<string>;
}

export function connect(rpcUrl: string, wsUrl = wsUrlFor(rpcUrl)): SolanaConnection {
  const rpc = createSolanaRpc(rpcUrl);
  const rpcSubscriptions = createSolanaRpcSubscriptions(wsUrl);
  const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions });
  return {
    rpc,
    async send(payer, instructions) {
      const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
      const signed = await pipe(
        createTransactionMessage({ version: 0 }),
        (message) => setTransactionMessageFeePayerSigner(payer, message),
        (message) => setTransactionMessageLifetimeUsingBlockhash(blockhash, message),
        (message) => appendTransactionMessageInstructions(instructions, message),
        (message) => signTransactionMessageWithSigners(message),
      );
      await sendAndConfirm(signed as Parameters<typeof sendAndConfirm>[0], { commitment: "confirmed" });
      return getSignatureFromTransaction(signed);
    },
  };
}

/** A keypair from the 64-number JSON array the Solana CLI writes. */
export async function signerFromJson(json: string): Promise<KeyPairSigner> {
  return createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(json) as number[]));
}

/** Pulls the program's error name out of a failed send, if the logs carry one. */
export function programErrorName(error: unknown): string | null {
  const seen = new Set<unknown>();
  const queue: unknown[] = [error];
  while (queue.length > 0) {
    const item = queue.shift();
    if (!item || typeof item !== "object" || seen.has(item)) continue;
    seen.add(item);
    const record = item as Record<string, unknown>;
    const logs = record.logs;
    if (Array.isArray(logs)) {
      const match = /Error Code: (\w+)/.exec(logs.join("\n"));
      if (match?.[1]) return match[1];
      if (logs.some((line) => typeof line === "string" && line.includes("already in use"))) return "AlreadyInUse";
    }
    queue.push(record.context, record.cause);
  }
  return null;
}
