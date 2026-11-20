// `npm run setup:check`: is the devnet demo ready? Read-only. Prints one line per check, and what to do if one fails.
import { existsSync } from "node:fs";
import { address } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { connect, DEFAULT_RPC, signerFromJson } from "@wardy-agent/providers";
import { DEVNET_FILE, readDevnetSetup } from "../apps/api/src/wiring.js";
import { fetchMaybeVault, WARDY_VAULT_PROGRAM_ADDRESS } from "../packages/providers/src/solana/vault/index.js";

let problems = 0;
const ok = (text: string) => console.log(`ok    ${text}`);
const bad = (text: string, fix: string) => {
  problems += 1;
  console.log(`FIX   ${text}\n      ${fix}`);
};

console.log(existsSync(".env") ? "ok    .env exists (optional)" : "-     no .env: fine, nothing needs a key");
const setup = readDevnetSetup();
if (!setup) {
  bad(`No ${DEVNET_FILE}`, "Run: npm run setup:devnet");
} else {
  const { rpc } = connect(process.env.SOLANA_RPC_URL || setup.rpcUrl || DEFAULT_RPC.devnet);
  const program = await rpc.getAccountInfo(WARDY_VAULT_PROGRAM_ADDRESS, { encoding: "base64" }).send();
  if (program.value?.executable) ok(`Vault program is deployed on devnet: ${WARDY_VAULT_PROGRAM_ADDRESS}`);
  else bad("The vault program isn't on devnet", "Run: solana program deploy target/deploy/wardy_vault.so -u devnet");

  const vault = await fetchMaybeVault(rpc, address(setup.vault));
  if (!vault.exists) bad(`No vault at ${setup.vault}`, "Run: npm run setup:devnet");
  else {
    ok(`Vault ${setup.vault}: ${Number(vault.data.perPaymentCap) / 1e6} per payment, ${Number(vault.data.dailyCap) / 1e6} a day${vault.data.frozen ? ", FROZEN" : ""}`);
    const [vaultToken] = await findAssociatedTokenPda({ mint: address(setup.mint), owner: address(setup.vault), tokenProgram: TOKEN_PROGRAM_ADDRESS });
    const held = (await rpc.getTokenAccountBalance(vaultToken).send()).value.uiAmountString;
    ok(`Vault holds ${held} demo dollars`);
  }
  const guard = await signerFromJson(JSON.stringify(setup.guardKey));
  const sol = Number((await rpc.getBalance(guard.address).send()).value) / 1e9;
  if (sol >= 0.02) ok(`Guard ${guard.address} has ${sol} devnet SOL for fees`);
  else bad(`Guard ${guard.address} is low on devnet SOL (${sol})`, "Send it some from https://faucet.solana.com");
}

if (problems > 0) process.exit(1);
console.log("\nReady. Start it with: WARDY_MODE=devnet npm run dev");
