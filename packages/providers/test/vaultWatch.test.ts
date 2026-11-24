import { afterEach, describe, expect, it, vi } from "vitest";
import { outflowsNotBy, watchAccount, wsUrlFor } from "../src/index.js";

const VAULT_ATA = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const GUARD = "AsKV3VBPWqzLu5TQ8yVXoYzQKz1bJ7d6Ah9XHgYjS4mT";
const OWNER = "Fn9tuC1iH2c9jWqMZ6Tq3h6dQvEYQ9YbY3K6m2Eo1dUa";
const THIEF = "6P8dx9ychoW1tMK9ry4QPY36RWwd6BPuv322VoVJvGVc";

class FakeSocket extends EventTarget {
  static last: FakeSocket | null = null;
  static opened = 0;
  sent: string[] = [];
  constructor(readonly url: string) {
    super();
    FakeSocket.last = this;
    FakeSocket.opened += 1;
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.dispatchEvent(new Event("close"));
  }
  notify(method: string) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ jsonrpc: "2.0", method, params: {} }) }));
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("watching the vault live", () => {
  it("uses the RPC's websocket address", () => {
    expect(wsUrlFor("https://api.devnet.solana.com")).toBe("wss://api.devnet.solana.com");
    expect(wsUrlFor("http://127.0.0.1:8899")).toBe("ws://127.0.0.1:8899");
  });

  it("subscribes to the vault, and one burst of changes is one look", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const watch = watchAccount({ wsUrl: "wss://rpc.test", account: VAULT_ATA, onChange, debounceMs: 500, WebSocketImpl: FakeSocket as unknown as typeof WebSocket });
    await vi.advanceTimersByTimeAsync(0);
    const socket = FakeSocket.last as FakeSocket;
    expect(JSON.parse(socket.sent[0] as string)).toMatchObject({ method: "accountSubscribe", params: [VAULT_ATA, { commitment: "confirmed" }] });
    socket.notify("accountNotification");
    socket.notify("accountNotification");
    socket.notify("somethingElse");
    await vi.advanceTimersByTimeAsync(600);
    expect(onChange).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it("reconnects after the socket drops, and looks once in case something moved meanwhile", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const before = FakeSocket.opened;
    const watch = watchAccount({ wsUrl: "wss://rpc.test", account: VAULT_ATA, onChange, debounceMs: 100, WebSocketImpl: FakeSocket as unknown as typeof WebSocket });
    await vi.advanceTimersByTimeAsync(0);
    (FakeSocket.last as FakeSocket).close();
    await vi.advanceTimersByTimeAsync(1_100);
    expect(FakeSocket.opened).toBe(before + 2);
    expect(onChange).toHaveBeenCalledTimes(1);
    watch.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.opened).toBe(before + 2);
  });
});

describe("money leaving the vault", () => {
  const rpc = (transactions: Record<string, string>) =>
    (async (_url: string, init: { body: string }) => {
      const { method, params } = JSON.parse(init.body) as { method: string; params: [string, Record<string, unknown>] };
      if (method === "getSignaturesForAddress") {
        expect(params[1].commitment).toBe("confirmed");
        return Response.json({ result: Object.keys(transactions).map((signature) => ({ signature, blockTime: 1_800_000_000, err: null })) });
      }
      const signer = transactions[params[0]] as string;
      return Response.json({
        result: {
          transaction: {
            message: {
              accountKeys: [{ pubkey: signer, signer: true }],
              instructions: [{ parsed: { type: "transferChecked", info: { source: VAULT_ATA, destination: THIEF, tokenAmount: { uiAmountString: "0.5" } } } }],
            },
          },
        },
      });
    }) as unknown as typeof fetch;

  it("a payment Wardy Agent's guard signed is its own, even before the ledger has it; one the owner's key signed isn't", async () => {
    const found = await outflowsNotBy({ rpcUrl: "https://rpc.test", vaultTokenAccount: VAULT_ATA, known: new Set(), guard: GUARD, fetchFn: rpc({ byGuard: GUARD, byOwnerKey: OWNER }) });
    expect(found).toEqual([{ tx: "byOwnerKey", amount: "0.5", destination: THIEF, at: new Date(1_800_000_000_000).toISOString() }]);
  });
});
