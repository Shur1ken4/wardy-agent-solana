// wardyFetch: a fetch that pays x402 APIs only through Wardy Agent. One line in an agent:
//   const fetch = createWardyFetch({ wardyUrl, agentToken });
// A 402 goes to Wardy Agent, which checks who is being paid and why. ALLOW: the request is retried with the payment.
// HOLD: it waits for the owner (or gives up after maxWaitMs). BLOCK: nothing is paid, and you get a WardyRefusal.
// The agent never holds a key or a balance.
import { HEADER_SIGNATURE, readPaymentRequired } from "./protocol.js";

export interface WardyFetchOptions {
  wardyUrl: string;
  agentToken: string;
  agentId?: string;
  fetch?: typeof fetch;
  /** How long to wait for the owner on a HOLD. 0 returns at once with the HOLD. */
  maxWaitMs?: number;
  pollMs?: number;
  /** Called with every Wardy Agent answer, for logging. */
  onVerdict?: (verdict: WardyAnswer) => void;
}

export interface WardyAnswer {
  verdictId: string;
  decision: "ALLOW" | "HOLD" | "BLOCK";
  riskScore: number;
  reasons: string[];
  nextStep: string;
  paymentSignature: string | null;
}

/** Wardy Agent didn't pay. `answer` says why, and what to do: never retry a BLOCK some other way. */
export class WardyRefusal extends Error {
  constructor(readonly answer: WardyAnswer) {
    super(`Wardy Agent ${answer.decision === "BLOCK" ? "refused" : "held"} this payment: ${answer.reasons[0] ?? answer.nextStep}`);
    this.name = "WardyRefusal";
  }
}

export function createWardyFetch(options: WardyFetchOptions): typeof fetch {
  const base = options.fetch ?? fetch;
  const wardy = (path: string, init: RequestInit = {}) =>
    base(`${options.wardyUrl.replace(/\/$/, "")}${path}`, {
      ...init,
      headers: { "content-type": "application/json", authorization: `Bearer ${options.agentToken}`, ...(init.headers ?? {}) },
    });

  return (async (input: string | URL | Request, init?: RequestInit) => {
    const first = await base(input, init);
    if (first.status !== 402) return first;
    const required = readPaymentRequired(first.headers);
    if (!required) return first; // A 402 with no x402 offer: nothing to pay.

    const asked = await wardy("/v1/x402/pay", { method: "POST", body: JSON.stringify({ paymentRequired: required, agentId: options.agentId ?? "x402-agent" }) });
    if (!asked.ok) {
      const body = (await asked.json().catch(() => ({}))) as { message?: string };
      throw new Error(`Wardy Agent refused the request: ${body.message ?? asked.status}`);
    }
    let answer = (await asked.json()) as WardyAnswer;
    options.onVerdict?.(answer);

    const deadline = Date.now() + (options.maxWaitMs ?? 0);
    while (!answer.paymentSignature && answer.nextStep === "wait_for_owner" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 2000));
      const status = await wardy(`/v1/x402/${answer.verdictId}`);
      if (status.ok) {
        const next = (await status.json()) as Partial<WardyAnswer>;
        answer = { ...answer, ...next, reasons: answer.reasons } as WardyAnswer;
      }
    }
    if (!answer.paymentSignature) throw new WardyRefusal(answer);

    const headers = new Headers(init?.headers);
    headers.set(HEADER_SIGNATURE, answer.paymentSignature);
    const paid = await base(input, { ...init, headers });
    // Still 402 after paying: the seller didn't settle, so Wardy Agent sends the money back to the vault.
    if (paid.status === 402) await wardy(`/v1/x402/${answer.verdictId}/unsettled`, { method: "POST", body: "{}" }).catch(() => undefined);
    return paid;
  }) as typeof fetch;
}
