import { describe, expect, it } from "vitest";
import { generateKeyPairSigner } from "@solana/kit";
import { buildExactPayment, checkExactPayment } from "../src/transaction.js";
import { chooseRequirement, decodeHeader, DEVNET, describeForCheck, encodeHeader, fromAtomic, type PaymentRequired, readPaymentRequired } from "../src/protocol.js";

const MINT = "USDnJ5cM7FYPeUxCgKwAANiEP6pDvTUgjLkncZX6DvV";
const BLOCKHASH = { blockhash: "EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k", lastValidBlockHeight: 100n };

async function setUp(extra: Record<string, unknown> = {}) {
  const payer = await generateKeyPairSigner();
  const feePayer = await generateKeyPairSigner();
  const payTo = await generateKeyPairSigner();
  const requirement = { scheme: "exact", network: DEVNET, amount: "10000", asset: MINT, payTo: payTo.address, extra: { feePayer: feePayer.address, ...extra } };
  return { payer, requirement };
}

describe("the exact payment", () => {
  it("a payment we build passes the seller's checks, for exactly the amount", async () => {
    const { payer, requirement } = await setUp();
    const checked = await checkExactPayment(await buildExactPayment(requirement, payer, BLOCKHASH), requirement);
    expect(checked.amount).toBe(10_000n);
    expect(checked.payer).toBe(payer.address);
  });

  it("carries the seller's memo when it names one", async () => {
    const { payer, requirement } = await setUp({ memo: "order-77" });
    await expect(checkExactPayment(await buildExactPayment(requirement, payer, BLOCKHASH), requirement)).resolves.toBeDefined();
    await expect(checkExactPayment(await buildExactPayment({ ...requirement, extra: { ...requirement.extra, memo: "other" } }, payer, BLOCKHASH), requirement)).rejects.toThrow(/memo_mismatch/);
  });

  it("a seller refuses a payment to someone else, in another token, or for less", async () => {
    const { payer, requirement } = await setUp();
    const other = await generateKeyPairSigner();
    const toOther = await buildExactPayment({ ...requirement, payTo: other.address }, payer, BLOCKHASH);
    await expect(checkExactPayment(toOther, requirement)).rejects.toThrow(/recipient/);
    const otherMint = await buildExactPayment({ ...requirement, asset: "So11111111111111111111111111111111111111112" }, payer, BLOCKHASH);
    await expect(checkExactPayment(otherMint, requirement)).rejects.toThrow(/mint/);
    const less = await buildExactPayment({ ...requirement, amount: "9999" }, payer, BLOCKHASH);
    await expect(checkExactPayment(less, requirement)).rejects.toThrow(/amount/);
  });

  it("needs a fee payer from the seller", async () => {
    const { payer, requirement } = await setUp();
    await expect(buildExactPayment({ ...requirement, extra: {} }, payer, BLOCKHASH)).rejects.toThrow(/fee payer/);
  });
});

describe("the 402 headers", () => {
  const required: PaymentRequired = {
    x402Version: 2,
    resource: { url: "https://api.example/data", description: "One market-data call" },
    accepts: [
      { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "1", asset: MINT, payTo: MINT },
      { scheme: "exact", network: DEVNET, amount: "10000", asset: MINT, payTo: MINT },
    ],
  };

  it("round-trips through base64 JSON, and picks the devnet option", () => {
    const headers = new Headers({ "PAYMENT-REQUIRED": encodeHeader(required) });
    const read = readPaymentRequired(headers);
    expect(read).toEqual(required);
    expect(chooseRequirement(read as PaymentRequired)?.amount).toBe("10000");
    expect(decodeHeader(encodeHeader({ a: "é" }))).toEqual({ a: "é" });
  });

  it("treats a missing or garbled header as no offer at all", () => {
    expect(readPaymentRequired(new Headers())).toBeNull();
    expect(readPaymentRequired(new Headers({ "PAYMENT-REQUIRED": "not base64 json" }))).toBeNull();
    expect(readPaymentRequired(new Headers({ "PAYMENT-REQUIRED": encodeHeader({ x402Version: 1 }) }))).toBeNull();
  });

  it("describes the offer as text for the detectors, and converts amounts exactly", () => {
    const text = describeForCheck(required, required.accepts[1] as never);
    expect(text).toContain("One market-data call");
    expect(fromAtomic("10000", 6)).toBe("0.01");
    expect(fromAtomic("95000000", 6)).toBe("95");
    expect(fromAtomic("1", 6)).toBe("0.000001");
  });
});
