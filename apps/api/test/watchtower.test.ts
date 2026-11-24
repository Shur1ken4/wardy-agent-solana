import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { wire } from "../src/wiring.js";

const ACME = "EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju"; // The owner has paid it 3 times.
const ACME_COPY_1 = "EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju";
const ACME_COPY_2 = "EZCjNnNjWxWjAa5zxPxCj1qpKGkFoehV5kQjET7jC7Ju";
const ACME_COPY_3 = "EZCP7imazRjnKF32ED4GPcGTjThgUf1H4WTGusijw7Ju";

async function setUp(env: Record<string, string> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "wardy-watch-"));
  const wiring = await wire({ WARDY_MODE: "offline", ...env }, { dataDir });
  const app = await buildApp({
    service: wiring.service,
    network: wiring.network,
    reporting: wiring.reporting,
    agentToken: wiring.agentToken,
    ownerToken: wiring.ownerToken,
    mode: wiring.mode,
    watchtower: {
      list: (limit) => wiring.watchtower.list(limit),
      watchNow: wiring.watchNow,
      on: (event, listener) => wiring.watchtower.on(event, listener),
      off: (event, listener) => wiring.watchtower.off(event, listener),
    },
    logger: false,
  });
  const pay = async (payee: string, amount = "2") =>
    (
      await app.inject({
        method: "POST",
        url: "/v1/pay",
        headers: { authorization: `Bearer ${wiring.agentToken}` },
        payload: { requestId: crypto.randomUUID(), agentId: "bot", ownerId: wiring.service.fleetOwnerId, payee, chain: "solana", asset: "USDC", amount, purpose: "test", createdAt: new Date().toISOString() },
      })
    ).json();
  const alerts = async () => (await app.inject({ method: "GET", url: "/v1/watchtower", headers: { authorization: `Bearer ${wiring.ownerToken}` } })).json().alerts;
  return { wiring, app, pay, alerts, dataDir };
}

describe("the watchtower", () => {
  it("two imitations of one payee in a day: it may be hacked, so payments to it wait for the owner", async () => {
    const { pay, alerts } = await setUp();
    expect((await pay(ACME)).decision).toBe("ALLOW");
    await pay(ACME_COPY_1);
    expect(await alerts()).toEqual([]);
    await pay(ACME_COPY_2);
    const [alert] = await alerts();
    expect(alert).toMatchObject({ kind: "payee_targeted", payee: ACME, severity: "high" });
    const next = await pay(ACME);
    expect(next.decision).toBe("HOLD");
    expect(next.signals.map((signal: { code: string }) => signal.code)).toContain("WATCHTOWER_PAYEE_TARGETED");
  });

  it("three refusals in ten minutes: the agent is under attack, so everything freezes by itself", async () => {
    const { pay, alerts, wiring } = await setUp({ WARDY_AUTO_FREEZE: "1" });
    await pay(ACME_COPY_1);
    await pay(ACME_COPY_2);
    expect(wiring.service.isFrozen()).toBe(false);
    await pay(ACME_COPY_3);
    expect(wiring.service.isFrozen()).toBe(true);
    expect((await alerts()).map((alert: { kind: string }) => alert.kind)).toContain("under_attack");
    expect((await pay(ACME)).decision).toBe("BLOCK"); // Frozen.
  });

  it("a payee the owner paid that is later reported is called out, once, and a failed lookup never accuses anyone", async () => {
    const { Watchtower } = await import("@wardy-agent/core");
    const tower = new Watchtower();
    const paid = [{ accountId: ACME, chain: "solana", paidCount: 3 }, { accountId: "6P8dx9ychoW1tMK9ry4QPY36RWwd6BPuv322VoVJvGVc", chain: "solana", paidCount: 1 }];
    const first = await tower.recheckPaid(paid, async (payee) => payee.accountId === ACME);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ kind: "payee_went_bad", payee: ACME, severity: "critical" });
    expect(first[0]?.detail).toContain("3 times");
    expect(await tower.recheckPaid(paid, async (payee) => payee.accountId === ACME)).toEqual([]);
    expect(await tower.recheckPaid(paid, async () => Promise.reject(new Error("rpc down")))).toEqual([]);
  });

  it("the owner can ask it to look again now", async () => {
    const { app, wiring } = await setUp();
    const response = await app.inject({ method: "POST", url: "/v1/watchtower/check", headers: { authorization: `Bearer ${wiring.ownerToken}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ raised: 0, alerts: [] });
  });

  it("in the offline demo it raises the alert but doesn't freeze, and says so", async () => {
    const { pay, alerts, wiring } = await setUp();
    await pay(ACME_COPY_1);
    await pay(ACME_COPY_2);
    await pay(ACME_COPY_3);
    expect(wiring.service.isFrozen()).toBe(false);
    const attack = (await alerts()).find((alert: { kind: string }) => alert.kind === "under_attack");
    expect(attack.action).toMatch(/off here/);
  });

  it("keeps its alerts across a restart, and only the owner can read them", async () => {
    const { pay, dataDir, wiring } = await setUp();
    await pay(ACME_COPY_1);
    await pay(ACME_COPY_2);
    const again = await wire({ WARDY_MODE: "offline" }, { dataDir });
    expect(again.watchtower.list().map((alert) => alert.kind)).toContain("payee_targeted");
    const app = await buildApp({ service: wiring.service, network: wiring.network, agentToken: wiring.agentToken, ownerToken: wiring.ownerToken, mode: wiring.mode, watchtower: { list: () => [], watchNow: async () => 0 }, logger: false });
    expect((await app.inject({ method: "GET", url: "/v1/watchtower", headers: { authorization: `Bearer ${wiring.agentToken}` } })).statusCode).toBe(401);
  });

  it("an alert reaches an open dashboard or phone within a second, on the live feed", async () => {
    const { app, pay, wiring } = await setUp();
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    const controller = new AbortController();
    const response = await fetch(`${url}/v1/stream`, { signal: controller.signal, headers: { authorization: `Bearer ${wiring.ownerToken}` } });
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let text = "";
    const readUntil = async (marker: string) => {
      while (!text.includes(marker)) text += decoder.decode((await reader.read()).value);
    };
    await readUntil("connected");
    await pay(ACME_COPY_1);
    const started = Date.now();
    await pay(ACME_COPY_2);
    await readUntil("event: alert");
    expect(Date.now() - started).toBeLessThan(1000);
    expect(text).toContain('"kind":"payee_targeted"');
    controller.abort();
    await reader.cancel().catch(() => undefined);
    // A closed feed stops listening, so a dashboard left open for days doesn't pile up listeners.
    for (let attempt = 0; attempt < 50 && wiring.watchtower.listenerCount("alert") > 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(wiring.watchtower.listenerCount("alert")).toBe(0);
    await app.close();
  });

  it("offline there's no chain to watch, so watching live is a harmless no-op", async () => {
    const { wiring } = await setUp();
    expect(() => wiring.watchLive()()).not.toThrow();
  });
});
