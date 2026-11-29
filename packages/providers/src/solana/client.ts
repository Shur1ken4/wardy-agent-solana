// The small amount of plumbing every Solana call here needs: an RPC, signing, sending and confirming. Plain Kit, so
// nothing hides what a transaction does.
import {
  appendTransactionMessageInstructions,
  createDefaultRpcTransport,
  createKeyPairSignerFromBytes,
  createSolanaRpcFromTransport,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getSignatureFromTransaction,
  type Instruction,
  isSolanaError,
  type KeyPairSigner,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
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

/** Didn't reach the network: nothing was sent, so it's safe to call this a failure. */
export class NotSentError extends Error {
  constructor(
    message: string,
    readonly reason: string,
  ) {
    super(message);
    this.name = "NotSentError";
  }
}

const isRateLimited = (error: unknown) =>
  isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) && (error.context as { statusCode?: number }).statusCode === 429;

/** Public RPCs rate-limit. Reads and sends are retried a few times on 429, with a growing pause. */
function retryingTransport(url: string, attempts = 5) {
  const transport = createDefaultRpcTransport({ url });
  return (async (request: Parameters<typeof transport>[0]) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await transport(request);
      } catch (error) {
        if (!isRateLimited(error) || attempt >= attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
  }) as typeof transport;
}

export interface SolanaConnection {
  rpc: ReturnType<typeof createSolanaRpcFromTransport>;
  /**
   * Returns the signature. Throws NotSentError when nothing could have landed, LandedRefusal when the program refused it
   * on chain, and any other error when it may have landed.
   */
  send(payer: KeyPairSigner, instructions: Instruction[], options?: SendOptions): Promise<string>;
}

export interface SendOptions {
  /**
   * Skip the RPC's simulation, so a refused transaction lands on chain as a failed one anyone can open in an explorer.
   * It still moves nothing: a failed transaction is rolled back, and only the fee is paid. For the devnet demo.
   */
  landRefusals?: boolean;
}

/** The program refused the transaction on chain. Nothing moved; the failed transaction is public. */
export class LandedRefusal extends Error {
  constructor(
    readonly signature: string,
    readonly logs: string[],
  ) {
    super("The program refused the transaction on chain.");
    this.name = "LandedRefusal";
  }
}

export function connect(rpcUrl: string, wsUrl = wsUrlFor(rpcUrl)): SolanaConnection {
  const rpc = createSolanaRpcFromTransport(retryingTransport(rpcUrl));
  const rpcSubscriptions = createSolanaRpcSubscriptions(wsUrl);
  const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions } as Parameters<typeof sendAndConfirmTransactionFactory>[0]);
  return {
    rpc,
    async send(payer, instructions, options = {}) {
      let signed;
      try {
        const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
        signed = await pipe(
          createTransactionMessage({ version: 0 }),
          (message) => setTransactionMessageFeePayerSigner(payer, message),
          (message) => setTransactionMessageLifetimeUsingBlockhash(blockhash, message),
          (message) => appendTransactionMessageInstructions(instructions, message),
          (message) => signTransactionMessageWithSigners(message),
        );
      } catch (error) {
        throw new NotSentError(`Couldn't prepare the transaction: ${(error as Error).message}`, "not_prepared");
      }
      try {
        await sendAndConfirm(signed as Parameters<typeof sendAndConfirm>[0], { commitment: "confirmed", ...(options.landRefusals ? { skipPreflight: true } : {}) });
      } catch (error) {
        if (options.landRefusals && !isRateLimited(error)) {
          // It may have landed as a failed transaction. Ask the chain, and keep its logs for the error name.
          const signature = getSignatureFromTransaction(signed);
          const landed = await rpc
            .getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" })
            .send()
            .catch(() => null);
          if (landed?.meta?.err) throw new LandedRefusal(signature, [...(landed.meta.logMessages ?? [])]);
        }
        // The RPC simulated it first and it failed: it was never broadcast. Keep the logs for the error name.
        if (isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE)) {
          throw Object.assign(new NotSentError("The transaction failed its simulation, so it was never sent.", "preflight_failed"), { cause: error });
        }
        if (isRateLimited(error)) throw new NotSentError("The RPC refused the request (rate limit).", "rpc_busy");
        throw error;
      }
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
