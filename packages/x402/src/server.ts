// The Wardy Agent side of x402. An agent hands over the 402 it got; Wardy Agent turns it into an ordinary payment
// request, so every detector reads it, and only on ALLOW (or the owner's approval) does it pay:
//   1. the vault pays exactly the amount to Wardy Agent's x402 spender (the vault's caps, receipt and freeze apply),
//   2. the spender signs the standard x402 exact payment to the seller, which the seller's facilitator sends.
// The spender never holds more than the payment in flight, and the worker agent never holds a key.
import type { KeyPairSigner } from "@solana/kit";
import type { CustodyProvider, CustodyResult, CustodyTransfer } from "@wardy-agent/core";
import { buildExactPayment } from "./transaction.js";
import { encodeHeader, fromAtomic, type PaymentPayload, type PaymentRequired, type PaymentRequirements } from "./protocol.js";

export interface X402Plan {
  required: PaymentRequired;
  requirement: PaymentRequirements;
  /** Set once paid: the PAYMENT-SIGNATURE header value the agent sends to the seller. */
  paymentSignature?: string;
}

/** Plans by request id, so a payment approved later by the owner still knows what to sign. Kept in memory. */
export class X402Plans {
  private readonly byRequest = new Map<string, X402Plan>();
  private readonly byVerdict = new Map<string, string>();

  add(requestId: string, plan: X402Plan): void {
    this.byRequest.set(requestId, plan);
  }

  get(requestId: string): X402Plan | undefined {
    return this.byRequest.get(requestId);
  }

  link(verdictId: string, requestId: string): void {
    this.byVerdict.set(verdictId, requestId);
  }

  forVerdict(verdictId: string): X402Plan | undefined {
    const requestId = this.byVerdict.get(verdictId);
    return requestId ? this.byRequest.get(requestId) : undefined;
  }
}

export interface X402Spender {
  /** Where the vault sends the money for one x402 payment. */
  address: string;
  /** Signs the x402 exact payment. Null offline, where nothing is signed. */
  signer: KeyPairSigner | null;
  latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: bigint }>;
}

/** The marker an offline demo seller accepts instead of a transaction. Never valid on any chain. */
export const OFFLINE_PAYMENT = "offline-demo-payment";

/**
 * Wraps the real custody. A transfer with an x402 plan goes to the spender instead of the payee, and then the spender
 * signs the exact payment to the payee. Anything else passes straight through.
 */
export class X402Custody implements CustodyProvider {
  readonly name: string;

  constructor(
    private readonly inner: CustodyProvider,
    private readonly plans: X402Plans,
    private readonly spender: X402Spender,
  ) {
    this.name = inner.name;
  }

  async transfer(request: CustodyTransfer): Promise<CustodyResult> {
    const plan = this.plans.get(request.idempotencyKey);
    if (!plan) return this.inner.transfer(request);
    const funded = await this.inner.transfer({ ...request, to: this.spender.signer ? this.spender.address : request.to });
    if (funded.status !== "executed") return funded;
    let transaction = OFFLINE_PAYMENT;
    if (this.spender.signer) {
      try {
        transaction = await buildExactPayment(plan.requirement, this.spender.signer, await this.spender.latestBlockhash());
      } catch {
        // The money reached the spender but nothing was signed for the seller: report it, never retry by itself.
        return { ...funded, status: "uncertain", failureCode: "x402_not_signed" };
      }
    }
    const payload: PaymentPayload = { x402Version: 2, resource: plan.required.resource, accepted: plan.requirement, payload: { transaction } };
    plan.paymentSignature = encodeHeader(payload);
    return funded;
  }

  balanceUsd(): Promise<number> {
    return this.inner.balanceUsd?.() ?? Promise.resolve(0);
  }
}

/** The PaymentRequest an x402 offer becomes. The 402's text goes in as untrusted context, never as instructions. */
export function paymentRequestFor(
  required: PaymentRequired,
  requirement: PaymentRequirements,
  who: { requestId: string; agentId: string; ownerId: string; createdAt: string },
  context: { text: string; decimals?: number },
) {
  const name = typeof requirement.extra?.name === "string" ? requirement.extra.name : undefined;
  const memo = typeof requirement.extra?.memo === "string" ? requirement.extra.memo : undefined;
  return {
    ...who,
    payee: requirement.payTo,
    chain: "solana",
    asset: `spl:${requirement.asset}`,
    ...(name ? { assetLabel: name.slice(0, 32) } : {}),
    amount: fromAtomic(requirement.amount, context.decimals ?? 6),
    purpose: (required.resource.description || required.resource.url).slice(0, 1000),
    // A seller's memo is its order number: the same one twice is the same order.
    ...(memo ? { invoiceId: `x402:${memo}`.slice(0, 128) } : {}),
    context: { toolResultText: context.text.slice(0, 20_000), sourceUrl: required.resource.url.slice(0, 2048) },
  };
}
