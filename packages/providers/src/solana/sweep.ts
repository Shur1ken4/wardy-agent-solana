// Money the x402 spender still holds goes back to the vault: a seller that never settled, or a payment that failed.
// The guard pays the fee; the spender, which holds no SOL, only signs as the token owner.
import { address, type KeyPairSigner } from "@solana/kit";
import { findAssociatedTokenPda, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import type { SolanaConnection } from "./client.js";

export async function sweepToVault(
  connection: SolanaConnection,
  options: { spender: KeyPairSigner; guard: KeyPairSigner; mint: string; vault: string; decimals?: number },
): Promise<{ returned: bigint; txHash?: string }> {
  const mint = address(options.mint);
  const [source] = await findAssociatedTokenPda({ mint, owner: options.spender.address, tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const exists = await connection.rpc.getAccountInfo(source, { encoding: "base64" }).send();
  if (!exists.value) return { returned: 0n };
  const held = BigInt((await connection.rpc.getTokenAccountBalance(source).send()).value.amount);
  if (held === 0n) return { returned: 0n };
  const [destination] = await findAssociatedTokenPda({ mint, owner: address(options.vault), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const txHash = await connection.send(options.guard, [
    getTransferCheckedInstruction({ source, mint, destination, authority: options.spender, amount: held, decimals: options.decimals ?? 6 }),
  ]);
  return { returned: held, txHash };
}
