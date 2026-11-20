// Address rules. Solana is the chain Wardy Agent pays on; the other formats are only recognised so a payment to
// the wrong chain can be caught. NEAR account ids allow only a-z 0-9 - _ . so lookalikes there are ASCII tricks.
const NEAR_ACCOUNT = /^(([a-z\d]+[-_])*[a-z\d]+\.)*([a-z\d]+[-_])*[a-z\d]+$/;
const IMPLICIT_HEX = /^[0-9a-f]{64}$/;
const IMPLICIT_ETH = /^0x[0-9a-f]{40}$/;
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const SOLANA_SHAPE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const EVM_CHAINS = new Set(["ethereum", "base", "arbitrum", "optimism", "polygon", "bsc", "avalanche"]);

export function isEvmChain(chain: string): boolean {
  return EVM_CHAINS.has(chain);
}

export function isValidNearAccount(accountId: string): boolean {
  return accountId.length >= 2 && accountId.length <= 64 && NEAR_ACCOUNT.test(accountId);
}

/** Valid as soon as someone sends to it, so "not on-chain" doesn't mean "doesn't exist". */
export function isImplicitAccount(accountId: string): boolean {
  return IMPLICIT_HEX.test(accountId) || IMPLICIT_ETH.test(accountId);
}

/** Decodes base58 to bytes, or null if a character isn't base58. */
export function base58Decode(text: string): Uint8Array | null {
  let value = 0n;
  for (const character of text) {
    const digit = BASE58.indexOf(character);
    if (digit === -1) return null;
    value = value * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }
  let leadingZeros = 0;
  while (text[leadingZeros] === "1") leadingZeros += 1;
  return new Uint8Array([...new Array<number>(leadingZeros).fill(0), ...bytes]);
}

/** A Solana address is base58 for exactly 32 bytes. Shape alone isn't enough: many 32-44 character strings decode to other lengths. */
export function isValidSolanaAddress(address: string): boolean {
  if (!SOLANA_SHAPE.test(address)) return false;
  return base58Decode(address)?.length === 32;
}

/** Kept for callers that only need the shape, such as telling an address from a business name. */
export function looksLikeSolanaAddress(address: string): boolean {
  return SOLANA_SHAPE.test(address);
}

/** An account id or address, as opposed to a business name such as "Acme Shop". */
export function looksLikeAddress(value: string): boolean {
  const text = value.trim();
  return (
    /^0x[0-9a-fA-F]{40}$/.test(text) ||
    IMPLICIT_HEX.test(text) ||
    (text.includes(".") && isValidNearAccount(text)) ||
    (looksLikeSolanaAddress(text) && /\d/.test(text) && /[A-Z]/.test(text))
  );
}

/** How a wallet usually shortens an address: the first and last four characters. Address poisoning copies exactly these. */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}
