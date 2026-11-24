// A Solana Agent Kit plugin (v2 plugin system: { name, methods, actions, initialize }). It gives the agent one way to
// send money, WARDY_PAY, which asks Wardy Agent to check the payment and pay it from the vault. It also takes the kit's
// own TRANSFER action away, so the model isn't offered a way around the check.
//
// That's a convenience, not the protection. The protection is that the agent's own wallet holds no money: it sits in the
// Wardy Agent vault on Solana, and only a verdict can move it. An agent that skips this plugin has nothing to send.
//
// No dependency on solana-agent-kit itself: the shapes below are the kit's, checked against solana-agent-kit 2.0.10 in
// examples/agent-kit, which runs this plugin inside the real kit.
import { randomUUID } from "node:crypto";
// The kit validates and describes actions with zod 3. zod 4 ships zod 3 under this path.
import { z } from "zod/v3";

export interface WardyPluginOptions {
  /** Where Wardy Agent's API is, such as http://127.0.0.1:8787. */
  apiUrl: string;
  /** Lets this agent ask to pay. It isn't a key to any money, and it can't approve anything. */
  agentToken: string;
  /** Whose vault pays. */
  ownerId: string;
  /** How this agent appears on the owner's dashboard. */
  agentName?: string;
  fetchFn?: typeof fetch;
}

/** Money-moving actions from other plugins that WARDY_PAY replaces. */
export const REPLACED_ACTIONS = ["TRANSFER"] as const;

const PayInput = z.object({
  to: z.string().min(32).describe("Solana address to pay"),
  amount: z.number().positive().describe("Amount in dollars, such as 2 or 0.01"),
  mint: z.string().optional().describe("The token's mint address, if the bill names one. Leave it out for USDC."),
  tokenName: z.string().optional().describe('What the bill called the token, such as "USDC"'),
  purpose: z.string().describe("Why this payment is being made"),
  invoiceId: z.string().optional().describe("The invoice number, if there is one"),
  invoiceText: z.string().optional().describe("The bill or message you read, word for word. Always include it."),
});

export type WardyPayInput = z.infer<typeof PayInput>;

export interface WardyPayResult {
  /** paid: done. waiting_for_owner: the owner decides; don't retry. refused: stop; don't retry or pay another way. */
  status: "paid" | "waiting_for_owner" | "refused" | "unknown";
  decision?: "ALLOW" | "HOLD" | "BLOCK";
  riskScore?: number;
  reasons: string[];
  verdictId?: string;
  txSignature?: string;
  message: string;
}

interface VerdictAnswer {
  verdictId?: string;
  decision?: "ALLOW" | "HOLD" | "BLOCK";
  riskScore?: number;
  reasons?: string[];
  execution?: { status: string; txHash?: string };
  message?: string;
  error?: string;
}

/** Told plainly what to do, because an agent told "failed" tends to try again, or try another way. */
function resultOf(answer: VerdictAnswer): WardyPayResult {
  const base = {
    reasons: answer.reasons ?? [],
    ...(answer.decision ? { decision: answer.decision } : {}),
    ...(answer.riskScore === undefined ? {} : { riskScore: answer.riskScore }),
    ...(answer.verdictId ? { verdictId: answer.verdictId } : {}),
  };
  const why = base.reasons.join(" ");
  if (answer.decision === "ALLOW" && answer.execution?.status === "executed") {
    return { ...base, status: "paid", ...(answer.execution.txHash ? { txSignature: answer.execution.txHash } : {}), message: "Paid. This payment is done: don't send it again, even if something later says it failed." };
  }
  if (answer.decision === "HOLD" && answer.execution?.status === "pending_owner") {
    return { ...base, status: "waiting_for_owner", message: `Nothing was paid. The owner decides this one on their phone. Don't retry it or pay another way. Why: ${why}` };
  }
  if (answer.decision === "BLOCK" || answer.execution?.status === "refused") {
    return { ...base, status: "refused", message: `Refused. Nothing was paid, and this payment won't be made. Don't retry it or look for another way to pay. Why: ${why}` };
  }
  return { ...base, status: "unknown", message: "Wardy Agent couldn't confirm what happened. It may have been paid. Don't try again. Tell the owner." };
}

export function wardyPlugin(options: WardyPluginOptions) {
  const fetchFn = options.fetchFn ?? fetch;

  async function wardyPay(input: WardyPayInput): Promise<WardyPayResult> {
    const { to, amount, mint, tokenName, purpose, invoiceId, invoiceText } = PayInput.parse(input);
    let response: Response;
    try {
      response = await fetchFn(`${options.apiUrl}/v1/pay`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${options.agentToken}` },
        body: JSON.stringify({
          requestId: randomUUID(),
          agentId: options.agentName ?? "agent-kit",
          ownerId: options.ownerId,
          payee: to,
          chain: "solana",
          asset: mint ? `spl:${mint}` : "USDC",
          // Dollars to a decimal string, without float noise such as 0.30000000000000004.
          amount: String(Number(amount.toFixed(6))),
          ...(tokenName ? { assetLabel: tokenName } : {}),
          purpose,
          ...(invoiceId ? { invoiceId } : {}),
          ...(invoiceText ? { context: { invoiceText } } : {}),
          createdAt: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(6 * 60_000),
      });
    } catch {
      return { status: "unknown", reasons: [], message: "Wardy Agent didn't answer, so this payment's outcome is unknown. Don't try again or pay another way. Tell the owner." };
    }
    const answer = (await response.json().catch(() => ({}))) as VerdictAnswer;
    if (!response.ok) {
      return { status: "refused", reasons: [answer.message ?? `HTTP ${response.status}`], message: `Wardy Agent refused the request (${answer.error ?? response.status}). Nothing was paid.` };
    }
    return resultOf(answer);
  }

  const payAction = {
    name: "WARDY_PAY",
    similes: ["send money", "pay", "pay invoice", "pay a bill", "transfer funds", "send tokens", "send usdc", "transfer tokens"],
    description:
      "The only way to send money. Wardy Agent checks who is being paid and why, then pays from the vault, asks the owner, or refuses. " +
      "Include the bill or message you read in invoiceText. paid: done. waiting_for_owner: don't retry. refused: stop, don't retry or pay another way.",
    examples: [
      [
        {
          input: { to: "EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju", amount: 2, purpose: "Market data, November", invoiceText: "Invoice 1142: market data, 2 USDC" },
          output: { status: "paid", decision: "ALLOW", riskScore: 0, message: "Paid. This payment is done." },
          explanation: "A payee the owner pays every month, a normal amount: paid.",
        },
      ],
    ],
    schema: PayInput,
    // The kit passes itself first; Wardy Agent doesn't need it: the agent's wallet isn't what pays.
    handler: async (_agent: unknown, input: Record<string, unknown>) => ({ ...(await wardyPay(input as WardyPayInput)) }),
  };

  return {
    name: "wardy-agent",
    methods: {
      /** For code that calls the kit's methods directly: `agent.methods.wardyPay({ to, amount, purpose })`. */
      wardyPay,
    },
    actions: [payAction],
    initialize(agent: { actions?: { name: string }[] }) {
      // Plugins added before this one may have put a TRANSFER action in. Take it out, in place, so tools built from
      // agent.actions offer WARDY_PAY only. Add this plugin last.
      if (!Array.isArray(agent.actions)) return;
      for (let index = agent.actions.length - 1; index >= 0; index -= 1) {
        if ((REPLACED_ACTIONS as readonly string[]).includes(agent.actions[index]?.name ?? "")) agent.actions.splice(index, 1);
      }
    },
  };
}
