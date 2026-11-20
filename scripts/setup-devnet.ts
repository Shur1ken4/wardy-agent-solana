// `npm run setup:devnet`: everything the devnet demo needs, on Solana **devnet** only (test money, worth nothing).
//   - a demo owner wallet and a separate Wardy Agent guard key, kept in the git-ignored .data/devnet/setup.json
//   - the demo dollar ("USDC (test)"), a token this project controls, because Circle's devnet USDC can't be minted
//   - the owner's vault, with caps of 5 per payment and 40 a day, holding 10 demo dollars
// Safe to run again: it skips whatever already exists. It needs a little devnet SOL in the Solana CLI's default wallet
// (~/.config/solana/id.json) to pay fees: get some free at https://faucet.solana.com.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { address, type KeyPairSigner, lamports } from "@solana/kit";
import { getCreateAccountInstruction, getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getInitializeMint2Instruction,
  getMintSize,
  getMintToInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { DEMO_USDC_MINT } from "@wardy-agent/core";
import { connect, DEFAULT_RPC, explorerAddress, signerFromJson } from "@wardy-agent/providers";
import { fetchMaybeVault, findVaultPda, getInitVaultInstructionAsync } from "../packages/providers/src/solana/vault/index.js";

const FILE = ".data/devnet/setup.json";
const RPC = process.env.SOLANA_RPC_URL || DEFAULT_RPC.devnet;
if (!RPC.includes("devnet") && !process.env.WARDY_ALLOW_CUSTOM_RPC) {
  throw new Error("setup:devnet only runs against devnet. SOLANA_RPC_URL points somewhere else.");
}
const USD = 1_000_000n;
const VAULT_FUNDS = 10n * USD; // The devnet server refuses to start above 10 dollars in the vault.

const solana = connect(RPC);
const { rpc } = solana;
const funder = await signerFromJson(readFileSync(join(homedir(), ".config/solana/id.json"), "utf8"));
const mintKey = await signerFromJson(readFileSync(join(homedir(), ".config/solana/wardy-demo-usd-mint.json"), "utf8"));
if (mintKey.address !== DEMO_USDC_MINT) throw new Error("The demo mint key doesn't match DEMO_USDC_MINT in packages/core/src/assets.ts.");

type Saved = { cluster: "devnet"; rpcUrl: string; mint: string; owner: string; ownerKey: number[]; guardKey: number[]; vault: string; spenderKey: number[] };
const saved: Partial<Saved> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};

async function keyFrom(bytes: number[] | undefined): Promise<{ signer: KeyPairSigner; bytes: number[] }> {
  if (bytes) return { signer: await signerFromJson(JSON.stringify(bytes)), bytes };
  // generateKeyPairSigner keeps the private key unextractable, so make the 64 bytes ourselves and import them.
  const { generateKeyPairSync } = await import("node:crypto");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32);
  const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const all = [...seed, ...pub];
  return { signer: await signerFromJson(JSON.stringify(all)), bytes: all };
}

async function balance(of: string): Promise<bigint> {
  return (await rpc.getBalance(address(of)).send()).value;
}

const owner = await keyFrom(saved.ownerKey);
const guard = await keyFrom(saved.guardKey);
// Receives one x402 payment's worth from the vault at a time, then signs the x402 payment. Needs no SOL: sellers pay fees.
const spender = await keyFrom(saved.spenderKey);
console.log(`Owner (the agent's human):  ${owner.signer.address}`);
console.log(`Guard (Wardy Agent's key):  ${guard.signer.address}`);
console.log(`x402 spender:               ${spender.signer.address}`);

// 1. A little SOL for fees: the owner opens the vault, the guard pays for receipts and payees' token accounts.
const funderBalance = await balance(funder.address);
console.log(`Fees come from ${funder.address}, which has ${Number(funderBalance) / 1e9} devnet SOL.`);
for (const [who, signer, want] of [["owner", owner.signer, 50_000_000n], ["guard", guard.signer, 150_000_000n]] as const) {
  const has = await balance(signer.address);
  if (has >= want / 2n) continue;
  if (funderBalance < want + 10_000_000n) throw new Error("Not enough devnet SOL for fees. Get some free at https://faucet.solana.com, then run this again.");
  await solana.send(funder, [getTransferSolInstruction({ source: funder, destination: signer.address, amount: lamports(want) })]);
  console.log(`Sent ${Number(want) / 1e9} devnet SOL to the ${who}.`);
}

// 2. The demo dollar. The owner may mint it, so the demo can be topped up without this machine's CLI wallet.
const mint = address(DEMO_USDC_MINT);
const mintAccount = await rpc.getAccountInfo(mint, { encoding: "base64" }).send();
if (!mintAccount.value) {
  const space = BigInt(getMintSize());
  const rent = await rpc.getMinimumBalanceForRentExemption(space).send();
  await solana.send(owner.signer, [
    getCreateAccountInstruction({ payer: owner.signer, newAccount: mintKey, lamports: rent, space, programAddress: TOKEN_PROGRAM_ADDRESS }),
    getInitializeMint2Instruction({ mint, decimals: 6, mintAuthority: owner.signer.address }),
  ]);
  console.log(`Created the demo dollar: ${explorerAddress(mint, "devnet")}`);
} else {
  console.log(`The demo dollar already exists: ${mint}`);
}

// 3. The vault, with the owner's caps, and Wardy Agent's guard as the only key that can ask it to pay.
// Once a phone has taken the vault over, keep pointing at its vault: this script never takes it back.
const vaultOwner = saved.owner && saved.owner !== owner.signer.address ? address(saved.owner) : owner.signer.address;
const [vault] = await findVaultPda({ owner: vaultOwner });
if (!(await fetchMaybeVault(rpc, vault)).exists) {
  await solana.send(owner.signer, [
    await getInitVaultInstructionAsync({ owner: owner.signer, mint, guard: guard.signer.address, perPaymentCap: 5n * USD, dailyCap: 40n * USD }),
  ]);
  console.log(`Opened the vault: ${explorerAddress(vault, "devnet")}`);
} else {
  console.log(`The vault already exists: ${vault}`);
}

// 4. Fill it up to 10 demo dollars.
const [vaultToken] = await findAssociatedTokenPda({ mint, owner: vault, tokenProgram: TOKEN_PROGRAM_ADDRESS });
const held = BigInt((await rpc.getTokenAccountBalance(vaultToken).send()).value.amount);
if (held < VAULT_FUNDS) {
  await solana.send(owner.signer, [getMintToInstruction({ mint, token: vaultToken, mintAuthority: owner.signer, amount: VAULT_FUNDS - held })]);
  console.log(`Topped the vault up to ${Number(VAULT_FUNDS) / 1e6} demo dollars.`);
} else {
  console.log(`The vault holds ${Number(held) / 1e6} demo dollars.`);
}

// 5. The owner's own token account, so they can withdraw.
const [ownerToken] = await findAssociatedTokenPda({ mint, owner: owner.signer.address, tokenProgram: TOKEN_PROGRAM_ADDRESS });
await solana.send(owner.signer, [getCreateAssociatedTokenIdempotentInstruction({ payer: owner.signer, ata: ownerToken, owner: owner.signer.address, mint })]);

mkdirSync(".data/devnet", { recursive: true });
const out: Saved = { cluster: "devnet", rpcUrl: RPC, mint, owner: vaultOwner, ownerKey: owner.bytes, guardKey: guard.bytes, vault, spenderKey: spender.bytes };
writeFileSync(FILE, `${JSON.stringify(out, null, 2)}\n`, { mode: 0o600 });
console.log(`\nSaved to ${FILE} (git-ignored). Now run: WARDY_MODE=devnet npm run dev`);
