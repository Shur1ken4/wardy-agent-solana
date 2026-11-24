// Money leaving the vault that Wardy Agent didn't send. Wardy Agent's own payments are in its ledger; anything else is
// the owner (a withdrawal, or paying a held payment from the phone) or someone with the owner's key. Either way the
// owner should hear about it at once. Read-only JSON-RPC, never throws.
export interface VaultOutflow {
  tx: string;
  at?: string;
  amount: string;
  destination: string;
}

export async function outflowsNotBy(
  options: {
    rpcUrl: string;
    vaultTokenAccount: string;
    known: ReadonlySet<string>;
    /**
     * Wardy Agent's guard key. A transaction it signed is Wardy Agent's own, even in the second before the ledger has
     * its signature, so a payment that just landed never looks like a theft.
     */
    guard?: string;
    since?: Date;
    limit?: number;
    fetchFn?: typeof fetch;
  },
): Promise<VaultOutflow[]> {
  const fetchFn = options.fetchFn ?? fetch;
  const rpc = async (method: string, params: unknown[]) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetchFn(options.rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "wardy-watch", method, params }),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 429 && attempt < 5) {
        await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
        continue;
      }
      const body = (await response.json()) as { result?: unknown; error?: unknown };
      if (body.error) throw new Error(`${method} failed`);
      return body.result;
    }
  };
  try {
    const signatures = (await rpc("getSignaturesForAddress", [options.vaultTokenAccount, { limit: options.limit ?? 20, commitment: "confirmed" }])) as { signature: string; blockTime: number | null; err: unknown }[];
    const found: VaultOutflow[] = [];
    for (const entry of signatures ?? []) {
      if (entry.err || options.known.has(entry.signature)) continue;
      if (options.since && entry.blockTime !== null && entry.blockTime * 1000 < options.since.getTime()) continue;
      const tx = (await rpc("getTransaction", [entry.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }])) as {
        transaction?: { message?: { accountKeys?: { pubkey: string; signer: boolean }[]; instructions?: { parsed?: { type?: string; info?: Record<string, unknown> } }[] } };
        meta?: { innerInstructions?: { instructions: { parsed?: { type?: string; info?: Record<string, unknown> } }[] }[] };
      } | null;
      if (options.guard && tx?.transaction?.message?.accountKeys?.some((key) => key.signer && key.pubkey === options.guard)) continue;
      const all = [...(tx?.transaction?.message?.instructions ?? []), ...(tx?.meta?.innerInstructions ?? []).flatMap((inner) => inner.instructions)];
      for (const instruction of all) {
        const type = instruction.parsed?.type;
        const info = instruction.parsed?.info ?? {};
        if ((type === "transfer" || type === "transferChecked") && info.source === options.vaultTokenAccount) {
          const amount = (info.tokenAmount as { uiAmountString?: string } | undefined)?.uiAmountString ?? String(info.amount ?? "?");
          found.push({ tx: entry.signature, amount, destination: String(info.destination), ...(entry.blockTime ? { at: new Date(entry.blockTime * 1000).toISOString() } : {}) });
        }
      }
    }
    return found;
  } catch {
    return [];
  }
}
