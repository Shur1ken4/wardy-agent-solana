import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { wire } from "../src/wiring.js";

async function setUp() {
  const wiring = await wire({ WARDY_MODE: "offline" }, { dataDir: mkdtempSync(join(tmpdir(), "wardy-policy-")) });
  const app = await buildApp({ service: wiring.service, network: wiring.network, agentToken: wiring.agentToken, ownerToken: wiring.ownerToken, mode: wiring.mode, logger: false });
  const pay = (payee: string, amount: string) =>
    app.inject({
      method: "POST",
      url: "/v1/pay",
      headers: { authorization: `Bearer ${wiring.agentToken}` },
      payload: { requestId: crypto.randomUUID(), agentId: "bot", ownerId: wiring.service.fleetOwnerId, payee, chain: "solana", asset: "USDC", amount, purpose: "test", createdAt: new Date().toISOString() },
    });
  const owner = { authorization: `Bearer ${wiring.ownerToken}` };
  const rules = { maxPerPayment: "5", dailyBudget: "40", approvalThreshold: "3", askForNewPayees: true };
  return { wiring, app, pay, owner, rules };
}

const KNOWN = "EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju";

describe("reviewable rules", () => {
  it("shows what a lower limit would have done to real decisions, and changes nothing yet", async () => {
    const { app, pay, owner, rules, wiring } = await setUp();
    expect((await pay(KNOWN, "2")).json().decision).toBe("ALLOW");
    expect((await pay(KNOWN, "2.5")).json().decision).toBe("ALLOW");

    const preview = (await app.inject({ method: "POST", url: "/v1/policy/preview", headers: owner, payload: { ...rules, maxPerPayment: "2.2" } })).json();
    expect(preview.checked).toBe(2);
    expect(preview.changed).toHaveLength(1);
    expect(preview.changed[0]).toMatchObject({ amount: "2.5", before: "ALLOW", after: "BLOCK" });
    expect(preview.changed[0].because).toMatch(/limit of 2.2/);
    expect(wiring.service.currentPolicy().maxPerPayment).toBe("5");
  });

  it("the same rules change nothing", async () => {
    const { app, pay, owner, rules } = await setUp();
    await pay(KNOWN, "2");
    const preview = (await app.inject({ method: "POST", url: "/v1/policy/preview", headers: owner, payload: rules })).json();
    expect(preview.changed).toEqual([]);
  });

  it("applying records the change in the audit chain, and the next payment follows it", async () => {
    const { app, pay, owner, rules, wiring } = await setUp();
    const applied = await app.inject({ method: "POST", url: "/v1/policy", headers: owner, payload: { ...rules, maxPerPayment: "1" } });
    expect(applied.json().policy.maxPerPayment).toBe("1");
    expect((await pay(KNOWN, "2")).json().decision).toBe("BLOCK");
    const audit = await wiring.service.auditReport(50);
    expect(audit.valid).toBe(true);
    expect(audit.records.some((record: { entry: { type: string } }) => record.entry.type === "policy_change")).toBe(true);
  });

  it("refuses nonsense limits, and is the owner's alone", async () => {
    const { app, owner, rules, wiring } = await setUp();
    expect((await app.inject({ method: "POST", url: "/v1/policy/preview", headers: owner, payload: { ...rules, maxPerPayment: "-1" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/policy", headers: { authorization: `Bearer ${wiring.agentToken}` }, payload: rules })).statusCode).toBe(401);
  });
});
