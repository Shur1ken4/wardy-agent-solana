// A 402 from a real pay.sh seller (the Solana Foundation's pay-kit), captured once and kept as a file, so this runs
// offline. examples/pay-sh runs live pay-kit sellers against Wardy Agent.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseRequirement, DEVNET, describeForCheck, readPaymentRequired } from "../src/protocol.js";

const captured = JSON.parse(readFileSync(new URL("./fixtures/pay-kit-0.13.1-402.json", import.meta.url), "utf8")) as { headers: Record<string, string> };
const CIRCLE_DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

describe("a pay.sh seller's 402 (pay-kit 0.13.1)", () => {
  it("is read as x402 v2 exact on devnet, with the seller's amount, token, payee and fee payer", () => {
    const required = readPaymentRequired(new Headers(captured.headers));
    expect(required).not.toBeNull();
    const requirement = chooseRequirement(required!, DEVNET);
    expect(requirement).toMatchObject({ scheme: "exact", network: DEVNET, amount: "10000", asset: CIRCLE_DEVNET_USDC });
    expect(requirement?.payTo).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    expect(requirement?.extra?.feePayer).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    expect(describeForCheck(required!, requirement!)).toContain(`asset: ${CIRCLE_DEVNET_USDC}`);
  });

  it("its MPP offer, the other rail pay.sh speaks, isn't mistaken for something Wardy Agent can pay", () => {
    expect(readPaymentRequired(new Headers({ "www-authenticate": captured.headers["www-authenticate"] as string }))).toBeNull();
  });
});
