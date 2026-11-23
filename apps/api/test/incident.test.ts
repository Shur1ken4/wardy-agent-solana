import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { wire } from "../src/wiring.js";

async function setUp() {
  const wiring = await wire({ WARDY_MODE: "offline" }, { dataDir: mkdtempSync(join(tmpdir(), "wardy-incident-")) });
  const app = await buildApp({ service: wiring.service, network: wiring.network, agentToken: wiring.agentToken, ownerToken: wiring.ownerToken, mode: wiring.mode, logger: false });
  const pay = (payee: string, amount: string) =>
    app.inject({
      method: "POST",
      url: "/v1/pay",
      headers: { authorization: `Bearer ${wiring.agentToken}` },
      payload: { requestId: crypto.randomUUID(), agentId: "bot", ownerId: wiring.service.fleetOwnerId, payee, chain: "solana", asset: "USDC", amount, purpose: "test", createdAt: new Date().toISOString() },
    });
  const owner = { authorization: `Bearer ${wiring.ownerToken}` };
  return { wiring, app, pay, owner };
}

describe("the Incident button", () => {
  it("freezes first, then lists what was paid and blocked, and checks the audit chain", async () => {
    const { app, pay, owner, wiring } = await setUp();
    expect((await pay("EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju", "2")).json().decision).toBe("ALLOW");
    expect((await pay("EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju", "2")).json().decision).toBe("BLOCK");

    const response = await app.inject({ method: "POST", url: "/v1/incident", headers: owner, payload: {} });
    expect(response.statusCode).toBe(200);
    const pack = response.json();
    expect(pack.kind).toBe("wardy-agent-incident-pack");
    expect(pack.containment.frozen).toBe(true);
    expect(wiring.service.isFrozen()).toBe(true);
    expect(pack.paid.map((row: { payee: string }) => row.payee)).toContain("EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju");
    expect(pack.blocked[0].reason).toMatch(/starts and ends like/);
    expect(pack.blocked[0].signature).toMatch(/^[0-9a-f]+$/);
    expect(pack.audit.valid).toBe(true);
    // Offline there's no chain: it says so, rather than inventing a path.
    expect(pack.traces[0]).toMatchObject({ trace: null, note: expect.stringMatching(/no chain/) });

    // Frozen means frozen: the next payment is refused.
    expect((await pay("EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju", "1")).json().decision).toBe("BLOCK");
    expect((await app.inject({ method: "GET", url: "/v1/incident", headers: owner })).json().pack.generatedAt).toBe(pack.generatedAt);
  });

  it("is the owner's button only: an agent can't trigger it", async () => {
    const { app, wiring } = await setUp();
    const response = await app.inject({ method: "POST", url: "/v1/incident", headers: { authorization: `Bearer ${wiring.agentToken}` }, payload: {} });
    expect(response.statusCode).toBe(401);
    expect(wiring.service.isFrozen()).toBe(false);
  });
});
