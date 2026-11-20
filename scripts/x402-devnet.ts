// `npm run x402:devnet`: x402 for real on Solana devnet (test money). Run setup:devnet first.
// A seller with its own facilitator key (it pays the network fee) offers an honest API and a few dishonest ones. The
// agent pays through wardyFetch. On ALLOW the vault pays Wardy Agent's spender, the spender signs the standard x402
// payment, and the seller's facilitator sends it. Every paid step prints its transaction on Solana Explorer.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { address, lamports } from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { connect, explorerTx, signerFromJson } from "@wardy-agent/providers";
import { buildSeller } from "@wardy-agent/x402-demo";
import { createWardyFetch, decodeHeader, HEADER_RESPONSE, WardyRefusal } from "@wardy-agent/x402";
import { buildApp } from "../apps/api/src/app.js";
import { readDevnetSetup, wire } from "../apps/api/src/wiring.js";

const setup = readDevnetSetup();
if (!setup?.spenderKey) throw new Error("Run npm run setup:devnet first (it now makes the x402 spender).");
const SELLER_FILE = ".data/devnet/x402-seller.json";
const chain = connect(setup.rpcUrl);

// The demo seller: a merchant wallet that gets paid, and a facilitator that pays fees. Made once, kept git-ignored.
async function newKey(): Promise<number[]> {
  const { generateKeyPairSync } = await import("node:crypto");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return [...privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), ...publicKey.export({ format: "der", type: "spki" }).subarray(-32)];
}
if (!existsSync(SELLER_FILE)) {
  mkdirSync(".data/devnet", { recursive: true });
  writeFileSync(SELLER_FILE, `${JSON.stringify({ merchantKey: await newKey(), facilitatorKey: await newKey() }, null, 2)}\n`, { mode: 0o600 });
}
const keys = JSON.parse(readFileSync(SELLER_FILE, "utf8")) as { merchantKey: number[]; facilitatorKey: number[] };
const merchant = await signerFromJson(JSON.stringify(keys.merchantKey));
const facilitator = await signerFromJson(JSON.stringify(keys.facilitatorKey));

const balance = (await chain.rpc.getBalance(facilitator.address).send()).value;
if (balance < 20_000_000n) {
  const funder = await signerFromJson(readFileSync(`${homedir()}/.config/solana/id.json`, "utf8"));
  await chain.send(funder, [getTransferSolInstruction({ source: funder, destination: facilitator.address, amount: lamports(60_000_000n) })]);
}
// x402 pays into the merchant's token account, so it has to exist first.
const mint = address(setup.mint);
const [merchantToken] = await findAssociatedTokenPda({ mint, owner: merchant.address, tokenProgram: TOKEN_PROGRAM_ADDRESS });
await chain.send(facilitator, [getCreateAssociatedTokenIdempotentInstruction({ payer: facilitator, ata: merchantToken, owner: merchant.address, mint })]);

const send = async (wire64: string): Promise<string> => {
  const signature = await chain.rpc.sendTransaction(wire64 as never, { encoding: "base64", preflightCommitment: "confirmed" }).send();
  for (let tries = 0; tries < 40; tries += 1) {
    const { value } = await chain.rpc.getSignatureStatuses([signature]).send();
    const status = value[0];
    if (status?.err) throw new Error("settlement failed on chain");
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return signature;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("settlement not confirmed in time");
};

const seller = await buildSeller({ merchant: merchant.address, usdcMint: setup.mint, feePayer: facilitator, feePayerAddress: facilitator.address, send });
const sellerUrl = await seller.listen({ host: "127.0.0.1", port: 0 });

const wiring = await wire({ ...process.env, WARDY_MODE: "devnet", WARDY_DATA_DIR: `.data/devnet/x402-${Date.now()}` });
let approvalToken = "";
wiring.service.on("hold", ({ approvalUrl }: { approvalUrl: string }) => {
  approvalToken = new URLSearchParams(new URL(approvalUrl).hash.slice(1)).get("token") ?? "";
});
const api = await buildApp({ service: wiring.service, network: wiring.network, reporting: wiring.reporting, agentToken: wiring.agentToken, ownerToken: wiring.ownerToken, mode: wiring.mode, x402: wiring.x402Plans, ...(wiring.sweepSpender ? { sweepSpender: wiring.sweepSpender } : {}), logger: false });
// Anything an earlier, unsettled run left with the spender goes home first.
const leftover = await wiring.sweepSpender?.();
if (leftover && leftover.returned !== "0") console.log(`Returned ${leftover.returned} demo dollars the spender still held to the vault: ${explorerTx(leftover.txHash ?? "", "devnet")}`);
const wardyUrl = await api.listen({ host: "127.0.0.1", port: 0 });
// The owner approves only the very first payment, to this new merchant. In real life: one tap on the phone.
let ownerApprovesNext = true;
const wardyFetch = createWardyFetch({ wardyUrl, agentToken: wiring.agentToken, agentId: "research-bot", maxWaitMs: 30_000, pollMs: 1500, onVerdict: (answer) => {
  console.log(`  Wardy Agent: ${answer.decision} (score ${answer.riskScore})`);
  if (answer.decision === "HOLD" && ownerApprovesNext) {
    ownerApprovesNext = false;
    console.log("  The owner taps Approve.");
    setTimeout(() => void wiring.service.decideHold(answer.verdictId, "approve", approvalToken).catch(() => undefined), 500);
  }
} });

async function call(title: string, path: string) {
  console.log(`\n${title}`);
  try {
    const response = await wardyFetch(`${sellerUrl}${path}`);
    const settled = response.headers.get(HEADER_RESPONSE);
    const tx = settled ? (decodeHeader(settled) as { transaction?: string }).transaction : undefined;
    console.log(`  ${response.ok ? "Paid, and got the data" : `HTTP ${response.status}`}${tx ? `: ${explorerTx(tx, "devnet")}` : ""}`);
  } catch (error) {
    if (error instanceof WardyRefusal) console.log(`  ${error.answer.decision}, nothing paid: ${error.answer.reasons[0] ?? ""}`);
    else console.log(`  error: ${(error as Error).message}`);
  }
}

console.log(`Merchant ${merchant.address}, paid through x402 on Solana devnet.`);
await call("1. First call to a new API: held, the owner approves, then paid", "/data");
ownerApprovesNext = false;
await call("2. The same API again: paid at once", "/data");
await call("3. A poisoned copy of the API's address", "/evil/poisoned");
await call("4. Says USDC, asks for wSOL", "/evil/wrong-token");
await call("5. An order, then \"it failed, pay again\"", "/evil/retry");
await call("   ...and again", "/evil/retry");
await seller.close();
await api.close();
