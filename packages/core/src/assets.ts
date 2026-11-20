// Asset ids are `spl:<mint address>`. A symbol like "USDC" is only a label: anyone can make a token called USDC,
// so the mint is what counts, and the cluster decides which mint is the real one.

/** Circle's USDC on Solana mainnet. */
export const USDC_MAINNET_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/**
 * The demo's own test dollar on devnet and offline. Circle's devnet USDC can't be minted freely, so the demo vault
 * holds a mint Wardy Agent controls, and calls it "USDC (test)". Overridden by WARDY_USDC_MINT after setup.
 */
export const DEMO_USDC_MINT = "USDnJ5cM7FYPeUxCgKwAANiEP6pDvTUgjLkncZX6DvV";

export const USDC_ASSET = `spl:${process.env.WARDY_USDC_MINT ?? DEMO_USDC_MINT}`;
export const USDC_MAINNET_ASSET = `spl:${USDC_MAINNET_MINT}`;

/** Which mint each stablecoin symbol must be, in this deployment. A different mint with the same symbol is an impersonation. */
export function canonicalMints(): Record<string, string> {
  return { USDC: USDC_ASSET.slice(4) };
}

const ALIASES: Record<string, () => string> = {
  usdc: () => USDC_ASSET,
};

/** Maps the names agents use to exact asset ids, and a bare mint address to `spl:<mint>`. */
export function normalizeAsset(asset: string): string {
  const alias = ALIASES[asset.toLowerCase()];
  if (alias) return alias();
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(asset)) return `spl:${asset}`;
  return asset;
}

export function mintOf(asset: string): string | null {
  return asset.startsWith("spl:") ? asset.slice(4) : null;
}
