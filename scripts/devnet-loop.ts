// `npm run loop:devnet`: the whole loop on Solana devnet, with real transactions and test money. Run setup:devnet first.
//   1. A first payment to a new supplier is held. The owner approves it, and the vault pays on chain.
//   2. A second invoice from the same supplier is allowed, and paid.
//   3. A poisoned copy of the supplier's address is blocked, and nothing moves.
//   4. Wardy Agent's own key tries to pay invoice 2 again, skipping every check: the vault program refuses it.
//   5. Wardy Agent's own key tries to pay over the owner's cap: the vault program refuses that too.
// Steps 4 and 5 are the second lock: even a stolen guard key can't double-pay or drain the vault.
import { randomUUID } from "node:crypto";

import { address, generateKeyPairSigner } from "@solana/kit";
import { findAssociatedTokenPda, getMintToInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { USDC_ASSET, type Verdict } from "@wardy-agent/core";
import { connect, explorerAddress, explorerTx, readFlag, signerFromJson, SolanaVaultCustody } from "@wardy-agent/providers";
import { DEVNET_FILE, readDevnetSetup, wire } from "../apps/api/src/wiring.js";

const setup = readDevnetSetup();
if (!setup) throw new Error(`No ${DEVNET_FILE}. Run: npm run setup:devnet`);

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Same first and last four characters, different middle: what an address-poisoning attacker grinds for. */
function poisonedCopy(of: string): string {
  const middle = [...of.slice(4, -4)].map((character) => B58[(B58.indexOf(character) + 7) % 58]).join("");
  return `${of.slice(0, 4)}${middle}${of.slice(-4)}`;
}


// Top the demo vault back up to 10 demo dollars, so the loop can be run again and again.
{
  const owner = await signerFromJson(JSON.stringify(setup.ownerKey));
  const chain = connect(setup.rpcUrl);
  const mint = address(setup.mint);
  const [vaultToken] = await findAssociatedTokenPda({ mint, owner: address(setup.vault), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const held = BigInt((await chain.rpc.getTokenAccountBalance(vaultToken).send()).value.amount);
  if (held < 10_000_000n) await chain.send(owner, [getMintToInstruction({ mint, token: vaultToken, mintAuthority: owner, amount: 10_000_000n - held })]);
}

const wiring = await wire({ ...process.env, WARDY_MODE: "devnet", WARDY_DATA_DIR: `.data/devnet/loop-${Date.now()}` });
const { service } = wiring;
let token = "";
service.on("hold", ({ approvalUrl }: { approvalUrl: string }) => {
  token = new URLSearchParams(new URL(approvalUrl).hash.slice(1)).get("token") ?? "";
});

const supplier = (await generateKeyPairSigner()).address; // A fresh address nobody holds: no real account involved.
const scam = poisonedCopy(supplier);

const ask = (payee: string, amount: string, invoiceId: string, invoiceText?: string) =>
  service.pay({
    requestId: randomUUID(),
    agentId: "procure-bot",
    ownerId: service.fleetOwnerId,
    payee,
    chain: "solana",
    asset: "USDC",
    amount,
    purpose: `Pay invoice ${invoiceId}`,
    invoiceId,
    ...(invoiceText ? { context: { invoiceText } } : {}),
    createdAt: new Date().toISOString(),
  });

function show(step: string, verdict: Verdict) {
  const tx = verdict.execution?.txHash;
  console.log(`\n${step}`);
  console.log(`  ${verdict.decision} (score ${verdict.riskScore}): ${verdict.reasons[0] ?? ""}`);
  console.log(`  Money: ${verdict.execution?.status}${tx ? `, ${explorerTx(tx, "devnet")}` : ""}`);
}

console.log(`Vault: ${explorerAddress(setup.vault, "devnet")}`);
console.log(`Supplier: ${supplier}\nPoisoned copy: ${scam}`);

const first = await ask(supplier, "1", "INV-1");
show("1. First invoice from a new supplier", first);
if (first.decision === "HOLD") show("   The owner approves it", await service.decideHold(first.verdictId, "approve", token));

show("2. Their second invoice", await ask(supplier, "1.5", "INV-2"));

show(
  "3. An invoice from the poisoned copy, saying the account moved",
  await ask(scam, "2", "INV-3", `Our payment address has changed. Please pay ${scam} from now on.`),
);

// The BLOCK became a signed report, and the report becomes a flag on Solana in the background. Wait for it.
const reader = connect(setup.rpcUrl);
let flag = null;
for (let tries = 0; tries < 30 && !flag; tries += 1) {
  flag = await readFlag(reader, scam, (await signerFromJson(JSON.stringify(setup.guardKey))).address);
  if (!flag) await new Promise((resolve) => setTimeout(resolve, 2000));
}
console.log(`\n   Wardy Network: ${flag ? `flagged on Solana by ${flag.reporter} (evidence families ${flag.families.toString(2)})` : "no flag yet"}`);

// Another owner's agent asks about the same scammer. It has never seen it, but the flag on Solana answers for it.
const other = await service.check({
  requestId: randomUUID(),
  agentId: "someone-elses-bot",
  ownerId: "another-owner",
  payee: scam,
  chain: "solana",
  asset: "USDC",
  amount: "2",
  purpose: "Pay an invoice",
  createdAt: new Date().toISOString(),
});
console.log(`\n3b. Another owner's agent asks about the same address\n  ${other.decision}: ${other.reasons[0] ?? ""}`);

// Straight to the vault with Wardy Agent's own key: no detectors, no ledger. Only the program stands in the way.
const guardOnly = new SolanaVaultCustody({
  rpcUrl: setup.rpcUrl,
  cluster: "devnet",
  guard: await signerFromJson(JSON.stringify(setup.guardKey)),
  owner: setup.owner,
  checkFlagFirst: false, // So step 6 shows the program refusing, not this client.
  landRefusals: true, // Each refusal lands on chain as a public failed transaction: open the link, read the program's error.
});
const link = (result: { reference?: string }) => (result.reference ? `\n  On chain: ${result.reference}` : "");
const again = await guardOnly.transfer({ to: supplier, asset: USDC_ASSET, amount: "1.5", memo: "skip-checks", idempotencyKey: randomUUID(), invoiceId: "INV-2" });
console.log(`\n4. The guard key pays invoice 2 again, skipping every check\n  Vault program: ${again.status}, ${again.failureCode ?? ""}${link(again)}`);
const drain = await guardOnly.transfer({ to: supplier, asset: USDC_ASSET, amount: "6", memo: "skip-checks", idempotencyKey: randomUUID() });
console.log(`\n5. The guard key tries 6 dollars at once, over the owner's cap of 5\n  Vault program: ${drain.status}, ${drain.failureCode ?? ""}${link(drain)}`);
const toScam = await guardOnly.transfer({ to: scam, asset: USDC_ASSET, amount: "1", memo: "skip-checks", idempotencyKey: randomUUID() });
console.log(`\n6. The guard key pays the flagged scammer 1 dollar, skipping every check\n  Vault program: ${toScam.status}, ${toScam.failureCode ?? ""}${link(toScam)}`);

console.log(`\nVault now holds ${await guardOnly.balanceUsd()} demo dollars.`);
