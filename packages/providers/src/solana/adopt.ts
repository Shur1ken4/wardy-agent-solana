// A phone owner takes over: their wallet made a vault with this server's guard, and the server starts paying from it.
// Checked on chain first, so nobody can point the server at a vault it can't use, or one with someone else's guard.
import { address, type KeyPairSigner } from "@solana/kit";
import { findAssociatedTokenPda, getMintToInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import type { SolanaConnection } from "./client.js";
import { fetchMaybeVault, findVaultPda } from "./vault/index.js";

export class AdoptError extends Error {}

export async function checkAdoptable(connection: Pick<SolanaConnection, "rpc">, owner: string, expect: { guard: string; mint: string }) {
  const [vault] = await findVaultPda({ owner: address(owner) });
  const state = await fetchMaybeVault(connection.rpc, vault);
  if (!state.exists) throw new AdoptError("There's no vault for this wallet on Solana yet.");
  if (state.data.guard !== expect.guard) throw new AdoptError("This vault names a different guard, so this server can't pay from it.");
  if (state.data.mint !== expect.mint) throw new AdoptError("This vault holds a different token.");
  return { vault, state: state.data };
}

/** Tops the demo vault up with demo dollars. Devnet only: the mint authority is the demo's own key. */
export async function topUp(connection: SolanaConnection, mintAuthority: KeyPairSigner, mint: string, vault: string, target: bigint): Promise<string | null> {
  const [vaultToken] = await findAssociatedTokenPda({ mint: address(mint), owner: address(vault), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const held = BigInt((await connection.rpc.getTokenAccountBalance(vaultToken).send()).value.amount);
  if (held >= target) return null;
  return connection.send(mintAuthority, [getMintToInstruction({ mint: address(mint), token: vaultToken, mintAuthority, amount: target - held })]);
}
