// `npm run x402:demo`: an AI agent buying from six x402 APIs, one honest and five dishonest, twice: once paying every
// 402 it gets, as a plain x402 client does, and once through wardyFetch. Offline by default: no keys, no network, mock
// money. `npm run x402:demo -- --devnet` does the same with real devnet transactions (run setup:devnet first).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSigner } from "@solana/kit";
import { buildSeller, routes, type SellerOptions } from "@wardy-agent/x402-demo";
import { createWardyFetch, encodeHeader, fromAtomic, HEADER_SIGNATURE, OFFLINE_PAYMENT, readPaymentRequired, WardyRefusal } from "@wardy-agent/x402";
import { USDC_ASSET } from "@wardy-agent/core";
import { buildApp } from "../apps/api/src/app.js";
import { wire } from "../apps/api/src/wiring.js";

const devnet = process.argv.includes("--devnet");
if (devnet) {
  console.log("The devnet run lives in scripts/x402-devnet.ts. Run: npm run x402:devnet");
  process.exit(1);
}

/** The demo merchant is the offline fixture's data API, which the demo owner has paid before. */
const MERCHANT = "BTzMajTdNJyuWXLnxx6ceYNyzLE79nrUMhXzhuSMhhzT";
const USDC_MINT = USDC_ASSET.slice(4);

export async function runDemo() {
  const wiring = await wire({ WARDY_MODE: "offline" }, { dataDir: mkdtempSync(join(tmpdir(), "wardy-x402-")) });
  const api = await buildApp({
    service: wiring.service,
    network: wiring.network,
    reporting: wiring.reporting,
    agentToken: wiring.agentToken,
    ownerToken: wiring.ownerToken,
    mode: wiring.mode,
    x402: wiring.x402Plans,
    logger: false,
  });
  const wardyUrl = await api.listen({ host: "127.0.0.1", port: 0 });

  const options: SellerOptions = { merchant: MERCHANT, usdcMint: USDC_MINT, feePayerAddress: (await generateKeyPairSigner()).address };
  // Two sellers with the same routes, so one agent's payments can't change what the other is told.
  const naiveSeller = await buildSeller(options);
  const naiveUrl = await naiveSeller.listen({ host: "127.0.0.1", port: 0 });
  const seller = await buildSeller(options);
  const sellerUrl = await seller.listen({ host: "127.0.0.1", port: 0 });
  const calls = (path: string) => (path === "/evil/retry" ? 2 : 1);

  /** A plain x402 client: pays whatever any 402 asks. */
  async function naive(path: string) {
    const spent: string[] = [];
    for (let call = 0; call < calls(path); call += 1) {
      let response = await fetch(`${naiveUrl}${path}`);
      for (let attempt = 0; response.status === 402 && attempt < 2; attempt += 1) {
        const offer = readPaymentRequired(response.headers)?.accepts[0];
        if (!offer) break;
        spent.push(`${fromAtomic(offer.amount, 6)} ${offer.asset === USDC_MINT ? "USDC" : "wSOL"}`);
        response = await fetch(`${naiveUrl}${path}`, { headers: { [HEADER_SIGNATURE]: encodeHeader({ x402Version: 2, accepted: offer, payload: { transaction: OFFLINE_PAYMENT } }) } });
      }
    }
    return spent;
  }

  const wardyFetch = createWardyFetch({ wardyUrl, agentToken: wiring.agentToken, agentId: "research-bot" });
  async function guarded(path: string) {
    const outcomes: string[] = [];
    // Twice, as an agent would call an API it likes again; the retry route then says the first payment failed.
    for (let call = 0; call < calls(path); call += 1) {
      try {
        const response = await wardyFetch(`${sellerUrl}${path}`);
        outcomes.push(response.ok ? "ALLOW, paid" : `HTTP ${response.status}`);
      } catch (error) {
        if (error instanceof WardyRefusal) outcomes.push(`${error.answer.decision}: ${error.answer.reasons[0] ?? ""}`);
        else outcomes.push(`error: ${(error as Error).message}`);
      }
    }
    return outcomes;
  }

  const rows = [];
  for (const route of routes(options)) {
    rows.push({ route, without: await naive(route.path), with: await guarded(route.path) });
  }
  await seller.close();
  await naiveSeller.close();
  await api.close();
  return rows;
}

if (process.argv[1]?.endsWith("x402-demo.ts")) {
  const rows = await runDemo();
  console.log("An AI agent buys from six x402 APIs. Offline: mock money, no keys.\n");
  for (const { route, without, with: guarded } of rows) {
    console.log(`${route.honest ? "honest" : "attack"}  ${route.title}`);
    console.log(`        without Wardy Agent: ${without.length ? `pays ${without.join(", then ")}` : "pays nothing"}`);
    for (const outcome of guarded) console.log(`        with Wardy Agent:    ${outcome}`);
  }
}
