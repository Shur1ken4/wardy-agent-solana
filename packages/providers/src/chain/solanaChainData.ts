// Account facts for the new-account detector, from plain Solana JSON-RPC. Every valid address can receive money, so
// an address with no history isn't "missing", it's unused. Nothing here throws: when RPC is down, the facts say so,
// and the detector reports ACCOUNT_DATA_UNAVAILABLE instead of crashing.
import { type AccountFacts, type AccountFactsSource, isValidSolanaAddress } from "@wardy-agent/core";

export interface SolanaChainDataOptions {
  rpcUrl: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/** getSignaturesForAddress returns at most this many per call; a full page means a busy, established address. */
const PAGE = 1000;

async function rpc(options: SolanaChainDataOptions, method: string, params: unknown[]): Promise<unknown> {
  const { fetchFn = fetch, timeoutMs = 15_000 } = options;
  const response = await fetchFn(options.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "wardy-agent", method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await response.json()) as { result?: unknown; error?: unknown };
  if (body.error || !("result" in body)) throw new Error(`RPC ${method} failed`);
  return body.result;
}

export async function getSolanaAccountFacts(address: string, options: SolanaChainDataOptions): Promise<AccountFacts> {
  const unavailable: AccountFacts = { accountId: address, available: false, exists: false, implicit: true, createdAt: null, txCount: null };
  if (!isValidSolanaAddress(address)) return { ...unavailable, available: true };
  try {
    const signatures = (await rpc(options, "getSignaturesForAddress", [address, { limit: PAGE, commitment: "confirmed" }])) as {
      blockTime: number | null;
    }[];
    if (!Array.isArray(signatures)) return unavailable;
    if (signatures.length === 0) {
      // No transactions, but someone may have funded it without a signature of its own showing up yet.
      const balance = (await rpc(options, "getBalance", [address, { commitment: "confirmed" }])) as { value?: number };
      const funded = typeof balance?.value === "number" && balance.value > 0;
      return { accountId: address, available: true, exists: funded, implicit: true, createdAt: null, txCount: 0 };
    }
    const oldest = signatures.at(-1)?.blockTime ?? null;
    // A full page only shows the latest 1000, so the oldest of them isn't the account's first: don't guess its age.
    const createdAt = signatures.length < PAGE && oldest !== null ? new Date(oldest * 1000).toISOString() : null;
    return { accountId: address, available: true, exists: true, implicit: true, createdAt, txCount: signatures.length };
  } catch {
    return unavailable;
  }
}

/** Cached, so a burst of payments to one payee costs one lookup. */
export class SolanaChainData implements AccountFactsSource {
  private readonly cache = new Map<string, { facts: AccountFacts; expires: number }>();

  constructor(
    private readonly options: SolanaChainDataOptions,
    private readonly cacheMs = 5 * 60_000,
  ) {}

  async getAccountFacts(address: string): Promise<AccountFacts> {
    const cached = this.cache.get(address);
    if (cached && cached.expires > Date.now()) return cached.facts;
    const facts = await getSolanaAccountFacts(address, this.options);
    if (facts.available) this.cache.set(address, { facts, expires: Date.now() + this.cacheMs });
    return facts;
  }
}
