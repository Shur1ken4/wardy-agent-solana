import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OFFLINE_TEST_SIGNING_KEY, publicKeyOf } from "@wardy-agent/core";
import { afterEach, describe, expect, it } from "vitest";
import { assertBalanceIsSafe, loadPolicy, OFFLINE_AGENT_TOKEN, OFFLINE_OWNER_TOKEN, wire } from "../src/wiring.js";

const dirs: string[] = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "wardy-agent-wiring-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const custody = { name: "fake", transfer: async () => ({ status: "failed" as const, provider: "fake" }) };


describe("offline mode", () => {
  it("is the default, and needs nothing at all", async () => {
    const wiring = await wire({}, { dataDir: tempDir() });
    expect(wiring.mode).toBe("offline");
    expect(wiring.service.providerName).toBe("mock");
    expect(wiring.agentToken).toBe(OFFLINE_AGENT_TOKEN);
    expect(wiring.ownerToken).toBe(OFFLINE_OWNER_TOKEN);
    expect(await wiring.service.publicKey()).toBe(await publicKeyOf(OFFLINE_TEST_SIGNING_KEY));
  });

  it("really checks and pays on the mock ledger", async () => {
    const wiring = await wire({}, { dataDir: tempDir(), seedHistory: false });
    const verdict = await wiring.service.pay({
      requestId: crypto.randomUUID(),
      agentId: "bot",
      ownerId: wiring.service.fleetOwnerId,
      payee: "EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju",
      asset: "USDC",
      amount: "2",
      purpose: "first payment",
      createdAt: new Date().toISOString(),
    });
    expect(verdict.decision).toBe("HOLD");
  });

  it("gives the demo owner a past, so a lookalike has someone to imitate, and doesn't repeat it on restart", async () => {
    const dir = tempDir();
    const pay = (wiring: Awaited<ReturnType<typeof wire>>, payee: string, amount: string) =>
      wiring.service.pay({
        requestId: crypto.randomUUID(),
        agentId: "bot",
        ownerId: wiring.service.fleetOwnerId,
        payee,
        asset: "USDC",
        amount,
        purpose: "demo",
        createdAt: new Date().toISOString(),
      });
    const wiring = await wire({}, { dataDir: dir });
    const blocked = await pay(wiring, "EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju", "2");
    expect(blocked.decision).toBe("BLOCK");
    expect(blocked.reasons.join(" ")).toContain("3 times");
    const restarted = await wire({}, { dataDir: dir });
    expect((await pay(restarted, "EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju", "1")).reasons.join(" ")).toContain("3 times");
  });

  it("publishes a report when a BLOCK has enough evidence, and the next agent is protected", async () => {
    const wiring = await wire({}, { dataDir: tempDir() });
    const blocked = await wiring.service.pay({
      requestId: crypto.randomUUID(),
      agentId: "bot",
      ownerId: wiring.service.fleetOwnerId,
      payee: "EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju",
      asset: "USDC",
      amount: "2",
      purpose: "demo",
      createdAt: new Date().toISOString(),
    });
    expect(blocked.networkReportId).toBeDefined();
    expect(wiring.reports.reportsFor("EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju", "solana")).toHaveLength(1);
    const other = await wiring.service.check({
      requestId: crypto.randomUUID(),
      agentId: "someone-elses-bot",
      ownerId: "4tXrQsQ4tCSzixYEKiTKS44m4NofGf3mjKTp3g3wzHH6",
      payee: "EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju",
      asset: "USDC",
      amount: "2",
      purpose: "demo",
      createdAt: new Date().toISOString(),
    });
    expect(other.decision).toBe("BLOCK");
    expect(other.signals.map((signal) => signal.code)).toContain("NETWORK_REPORTED_SCAM");
  });

  it("keeps each mode's records apart by default", async () => {
    const dir = tempDir();
    const wiring = await wire({ WARDY_DATA_DIR: join(dir, "here") });
    expect(wiring.dataDir).toBe(join(dir, "here"));
  });
});

describe("the approval link", () => {
  it("keeps its token after the #, which browsers never send to a server", async () => {
    const wiring = await wire({ WARDY_MODE: "offline" }, { dataDir: tempDir() });
    let link = "";
    wiring.service.once("hold", ({ approvalUrl }) => {
      link = approvalUrl;
    });
    await wiring.service.pay({ requestId: crypto.randomUUID(), agentId: "bot", ownerId: wiring.service.fleetOwnerId, payee: "4tGJnnwvXSPajqJnWCMRKkQiKWEJ8kjMwjQAWyBSfvVC", chain: "solana", asset: "USDC", amount: "1", purpose: "demo", createdAt: new Date().toISOString() });
    const url = new URL(link);
    expect(url.search).toBe("");
    expect(url.pathname).toMatch(/^\/approve\//);
    expect(new URLSearchParams(url.hash.slice(1)).get("token")).toMatch(/^[0-9a-f]+$/);
  });
});

describe("mode selection", () => {
  it("refuses an unknown mode", async () => {
    await expect(wire({ WARDY_MODE: "production" }, { dataDir: tempDir() })).rejects.toThrow(/offline or devnet/);
  });
});

/** A devnet setup file that doesn't exist, so these tests never touch a real one on this machine. */
const NO_SETUP = "/nonexistent/wardy/setup.json";

describe("devnet mode", () => {
  it("won't start without a devnet vault, and says how to make one", async () => {
    await expect(wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP }, { dataDir: tempDir() })).rejects.toThrow(/npm run setup:devnet/);
  });

  it("creates its throw-away secrets once, privately, and keeps them", async () => {
    const dir = tempDir();
    const first = await wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP }, { dataDir: dir, custody });
    const second = await wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP }, { dataDir: dir, custody });
    expect(second.agentToken).toBe(first.agentToken);
    expect(first.agentToken).not.toBe(OFFLINE_AGENT_TOKEN);
    expect(JSON.parse(readFileSync(join(dir, "secrets.json"), "utf8")).ownerToken).toBe(first.ownerToken);
  });

  it("prefers credentials from the environment", async () => {
    const wiring = await wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP, WARDY_AGENT_TOKEN: "mine" }, { dataDir: tempDir(), custody });
    expect(wiring.agentToken).toBe("mine");
  });

  it("refuses to start with more than the safety limit in the vault", async () => {
    const rich = { ...custody, balanceUsd: async () => 11 };
    await expect(wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP }, { dataDir: tempDir(), custody: rich })).rejects.toThrow(/10-dollar safety limit/);
  });

  it("starts at the limit, and above it only when told to", async () => {
    await expect(assertBalanceIsSafe({ ...custody, balanceUsd: async () => 10 }, false)).resolves.toBeUndefined();
    const rich = { ...custody, balanceUsd: async () => 500 };
    await expect(wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP, WARDY_I_UNDERSTAND_RISK: "1" }, { dataDir: tempDir(), custody: rich })).resolves.toBeDefined();
  });

  it("fails closed when the balance can't be read", async () => {
    const broken = { ...custody, balanceUsd: () => Promise.reject(new Error("rpc down")) };
    await expect(wire({ WARDY_MODE: "devnet", WARDY_DEVNET_FILE: NO_SETUP }, { dataDir: tempDir(), custody: broken })).rejects.toThrow(/won't start/);
  });
});

describe("loadPolicy", () => {
  it("reads config/policy.json", () => {
    expect(loadPolicy()).toMatchObject({ maxPerPayment: "5", dailyBudget: "40", approvalThreshold: "3" });
  });
});

describe("the offline demo on a machine with a real .env", () => {
  it("stays the demo owner, so the printed demo setup works", async () => {
    const wiring = await wire({ WARDY_MODE: "offline", AGENT_OWNER_ACCOUNT_ID: "AAi3GQRpwms3SxW2r52yFFqoAopS5oNaiEADabW8za42" }, { dataDir: tempDir() });
    expect(wiring.service.fleetOwnerId).toBe("demo-owner");
  });
});
