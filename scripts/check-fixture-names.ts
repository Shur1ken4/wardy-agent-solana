// `npm run check:fixtures`: confirms every demo address has no history on Solana mainnet. The demo addresses are
// random keys nobody holds, and the lookalikes are made by changing the middle of one. A demo must never accuse a
// real account, so run this again before submitting. Read-only, no keys.
import accounts from "../packages/providers/fixtures/accounts.json" with { type: "json" };
import { getSolanaAccountFacts } from "@wardy-agent/providers";

const options = { rpcUrl: process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com" };
let problems = 0;

for (const address of Object.keys(accounts)) {
  const facts = await getSolanaAccountFacts(address, options);
  if (!facts.available) {
    console.log(`UNKNOWN  ${address}: couldn't reach Solana`);
    problems += 1;
  } else if (facts.exists || (facts.txCount ?? 0) > 0) {
    console.log(`USED     ${address}: this address has history on mainnet, so replace the fixture`);
    problems += 1;
  } else {
    console.log(`unused   ${address}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 1200)); // The public RPC rate-limits.
}

if (problems > 0) process.exit(1);
console.log("No fixture address has any history on Solana mainnet.");
