// x402 v2, the "exact" scheme on Solana, as the spec at github.com/coinbase/x402 defines it (read 2026-11-20):
// - the seller answers 402 with a PAYMENT-REQUIRED header: base64 JSON PaymentRequired
// - the buyer retries with PAYMENT-SIGNATURE: base64 JSON PaymentPayload, whose payload.transaction is a partially
//   signed transaction the seller's facilitator co-signs as fee payer and sends
// - the seller answers with PAYMENT-RESPONSE: base64 JSON SettlementResponse
// The transaction must be exactly: SetComputeUnitLimit, SetComputeUnitPrice, one TransferChecked to the ATA of payTo,
// and a Memo. Everything here is plain data and pure functions, so it runs in Node and in a browser.
import { z } from "zod";

export const HEADER_REQUIRED = "payment-required";
export const HEADER_SIGNATURE = "payment-signature";
export const HEADER_RESPONSE = "payment-response";

export const NETWORKS = {
  "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp": "mainnet",
  "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1": "devnet",
} as const;
export const DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

const Base58 = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);

export const PaymentRequirementsSchema = z.object({
  scheme: z.string(),
  network: z.string(),
  /** Atomic units, as a string. */
  amount: z.string().regex(/^\d+$/),
  /** The token's mint. */
  asset: Base58,
  payTo: Base58,
  maxTimeoutSeconds: z.number().int().positive().optional(),
  extra: z.record(z.string(), z.unknown()).optional(),
});
export type PaymentRequirements = z.output<typeof PaymentRequirementsSchema>;

export const ResourceSchema = z.object({
  url: z.string(),
  description: z.string().optional(),
  mimeType: z.string().optional(),
});

export const PaymentRequiredSchema = z.object({
  x402Version: z.literal(2),
  error: z.string().optional(),
  resource: ResourceSchema,
  accepts: z.array(PaymentRequirementsSchema).min(1),
  extensions: z.record(z.string(), z.unknown()).optional(),
});
export type PaymentRequired = z.output<typeof PaymentRequiredSchema>;

export interface PaymentPayload {
  x402Version: 2;
  resource?: z.output<typeof ResourceSchema>;
  accepted: PaymentRequirements;
  payload: { transaction: string };
}

export interface SettlementResponse {
  success: boolean;
  transaction?: string;
  network: string;
  payer?: string;
  errorReason?: string;
}

function toBase64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

function fromBase64(value: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(value), (character) => character.charCodeAt(0)));
}

export const encodeHeader = (value: unknown): string => toBase64(JSON.stringify(value));

export function decodeHeader(value: string): unknown {
  return JSON.parse(fromBase64(value));
}

/** The PaymentRequired a 402 carries, or null if it carries none we can read. */
export function readPaymentRequired(headers: Headers): PaymentRequired | null {
  const raw = headers.get(HEADER_REQUIRED);
  if (!raw) return null;
  try {
    const parsed = PaymentRequiredSchema.safeParse(decodeHeader(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The one requirement we can pay: exact, on the network we run on. */
export function chooseRequirement(required: PaymentRequired, network: string = DEVNET): PaymentRequirements | null {
  return required.accepts.find((option) => option.scheme === "exact" && option.network === network) ?? null;
}

/** What the agent saw, word for word, so Wardy Agent's detectors read it as untrusted text. Never as instructions. */
export function describeForCheck(required: PaymentRequired, requirement: PaymentRequirements): string {
  return [
    `HTTP 402 Payment Required for ${required.resource.url}`,
    required.resource.description ? `description: ${required.resource.description}` : "",
    required.error ? `error: ${required.error}` : "",
    `amount (atomic): ${requirement.amount}`,
    `asset: ${requirement.asset}`,
    `pay to: ${requirement.payTo}`,
    requirement.extra ? `extra: ${JSON.stringify(requirement.extra)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Atomic units to a decimal string: 10000 with 6 decimals is "0.01". */
export function fromAtomic(amount: string, decimals: number): string {
  const padded = amount.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals) || "0";
  const fraction = padded.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${BigInt(whole)}.${fraction}` : `${BigInt(whole)}`;
}
