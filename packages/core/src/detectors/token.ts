// D7. A token's name and symbol are free text: anyone can mint a token called USDC in a minute. If the payee calls
// the token a stablecoin we know, the mint must be that stablecoin's real mint, or the "payment" is worthless to an
// honest seller and a trick on the agent's owner (or a way to make a fake balance look real).
import { canonicalMints, mintOf } from "../assets.js";
import { makeSignal } from "../config.js";
import type { PaymentRequest, Signal } from "../types.js";

function symbolIn(label: string): string | null {
  const upper = label.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for (const symbol of Object.keys(canonicalMints())) if (upper === symbol || upper.startsWith(symbol)) return symbol;
  return null;
}

export function tokenSignals(request: Pick<PaymentRequest, "asset" | "assetLabel" | "chain">): Signal[] {
  if (request.chain !== "solana" || !request.assetLabel) return [];
  const symbol = symbolIn(request.assetLabel);
  const mint = mintOf(request.asset);
  if (!symbol || !mint) return [];
  const real = canonicalMints()[symbol];
  if (!real || real === mint) return [];
  return [
    makeSignal("TOKEN_IMPERSONATION", `This token calls itself ${symbol}, but it isn't the real ${symbol} mint.`, {
      symbol,
      mint,
      realMint: real,
    }),
  ];
}
