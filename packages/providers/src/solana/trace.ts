// Where did the money go? From a wallet that was paid, follow its token account's outgoing transfers of one mint, a few
// hops deep, using plain JSON-RPC (jsonParsed). It shows the path for an exchange or an incident responder; it doesn't
// judge it. Read-only, never throws: a hop the RPC can't answer is marked as unknown.
export interface TraceHop {
  wallet: string;
  /** Token units in, as a decimal string, on the edge that led here. */
  amount?: string;
  tx?: string;
  at?: string;
  /** How many payments this edge adds up, when more than one. */
  payments?: number;
  next: TraceHop[];
  /** Set when this hop couldn't be followed: the RPC failed, or the limit was reached. */
  stopped?: string;
}

export interface TraceOptions {
  rpcUrl: string;
  mint: string;
  /** Only transfers after this moment. */
  since: Date;
  hops?: number;
  perHop?: number;
  fetchFn?: typeof fetch;
}

type Rpc = (method: string, params: unknown[]) => Promise<unknown>;

function rpcFor(options: TraceOptions): Rpc {
  const fetchFn = options.fetchFn ?? fetch;
  return async (method, params) => {
    // Public RPCs rate-limit a burst of reads: wait and try again a few times.
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetchFn(options.rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "wardy-trace", method, params }),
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
}

interface ParsedInstruction {
  program?: string;
  parsed?: { type?: string; info?: { source?: string; destination?: string; mint?: string; amount?: string; tokenAmount?: { uiAmountString?: string } } };
}

async function tokenAccountsOf(rpc: Rpc, wallet: string, mint: string): Promise<string[]> {
  const result = (await rpc("getTokenAccountsByOwner", [wallet, { mint }, { encoding: "jsonParsed" }])) as { value?: { pubkey: string }[] };
  return (result?.value ?? []).map((entry) => entry.pubkey);
}

async function ownerOf(rpc: Rpc, tokenAccount: string): Promise<string | null> {
  const result = (await rpc("getAccountInfo", [tokenAccount, { encoding: "jsonParsed" }])) as { value?: { data?: { parsed?: { info?: { owner?: string } } } } };
  return result?.value?.data?.parsed?.info?.owner ?? null;
}

/** Outgoing transfers of the mint from one token account, after `since`. */
async function outgoing(rpc: Rpc, tokenAccount: string, options: TraceOptions): Promise<{ destination: string; amount: string; tx: string; at?: string }[]> {
  const signatures = (await rpc("getSignaturesForAddress", [tokenAccount, { limit: 25 }])) as { signature: string; blockTime: number | null; err: unknown }[];
  const out: { destination: string; amount: string; tx: string; at?: string }[] = [];
  for (const entry of signatures ?? []) {
    if (entry.err || (entry.blockTime !== null && entry.blockTime * 1000 < options.since.getTime())) continue;
    const tx = (await rpc("getTransaction", [entry.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }])) as {
      transaction?: { message?: { instructions?: ParsedInstruction[] } };
      meta?: { innerInstructions?: { instructions: ParsedInstruction[] }[] };
    } | null;
    const all = [...(tx?.transaction?.message?.instructions ?? []), ...(tx?.meta?.innerInstructions ?? []).flatMap((inner) => inner.instructions)];
    for (const instruction of all) {
      const info = instruction.parsed?.info;
      const type = instruction.parsed?.type;
      if ((type !== "transfer" && type !== "transferChecked") || info?.source !== tokenAccount || !info.destination) continue;
      if (type === "transferChecked" && info.mint !== options.mint) continue;
      out.push({
        destination: info.destination,
        amount: info.tokenAmount?.uiAmountString ?? info.amount ?? "?",
        tx: entry.signature,
        ...(entry.blockTime ? { at: new Date(entry.blockTime * 1000).toISOString() } : {}),
      });
    }
    if (out.length >= (options.perHop ?? 5)) break;
  }
  return out;
}

export async function traceFunds(wallet: string, options: TraceOptions): Promise<TraceHop> {
  const rpc = rpcFor(options);
  const seen = new Set<string>();
  const follow = async (node: TraceHop, depth: number): Promise<TraceHop> => {
    if (seen.has(node.wallet)) return { ...node, stopped: "seen before" };
    seen.add(node.wallet);
    if (depth >= (options.hops ?? 2)) return { ...node, stopped: "hop limit" };
    try {
      const accounts = await tokenAccountsOf(rpc, node.wallet, options.mint);
      // Several payments to one wallet become one line: the total, and the latest transaction.
      const byOwner = new Map<string, { amount: number; tx: string; at?: string; count: number }>();
      for (const account of accounts) {
        for (const edge of await outgoing(rpc, account, options)) {
          const owner = (await ownerOf(rpc, edge.destination)) ?? edge.destination;
          const before = byOwner.get(owner);
          const amount = Number(edge.amount) || 0;
          if (before) byOwner.set(owner, { ...before, amount: before.amount + amount, count: before.count + 1 });
          else byOwner.set(owner, { amount, tx: edge.tx, ...(edge.at ? { at: edge.at } : {}), count: 1 });
        }
      }
      for (const [owner, edge] of byOwner) {
        const amount = String(Math.round(edge.amount * 1e6) / 1e6);
        node.next.push(await follow({ wallet: owner, amount, tx: edge.tx, ...(edge.at ? { at: edge.at } : {}), ...(edge.count > 1 ? { payments: edge.count } : {}), next: [] }, depth + 1));
      }
      return node;
    } catch {
      return { ...node, stopped: "RPC didn't answer" };
    }
  };
  return follow({ wallet, next: [] }, 0);
}
