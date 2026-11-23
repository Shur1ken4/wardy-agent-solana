// "What would this rule change have done?" Replays recent payment decisions with a proposed policy, before it's
// applied. Only the owner's own rules change: every other finding on each payment (a poisoned address, a repeat, the
// network) stays exactly as it was found, so the preview shows the effect of the rule and nothing else.
import { decide } from "./decision.js";
import type { LedgerSnapshot } from "./ledger.js";
import { type OwnerPolicy, OwnerPolicySchema, policySignals } from "./policy.js";
import type { Decision, PaymentRequest, Verdict } from "./types.js";

export interface PolicyChange {
  verdictId: string;
  createdAt: string;
  payee: string;
  amount: string;
  asset: string;
  before: Decision;
  after: Decision;
  /** The first rule that now decides it, in plain words. */
  because: string;
}

export interface PolicyPreview {
  days: number;
  checked: number;
  changed: PolicyChange[];
  counts: { before: Record<Decision, number>; after: Record<Decision, number> };
}

const RANK: Record<Decision, number> = { ALLOW: 0, HOLD: 1, BLOCK: 2 };

/** Stricter: name the new rule that bites. Looser: say which rule no longer applies. */
function becauseOf(before: Decision, after: Decision, rules: { message: string; points: number }[], reasons: string[]): string {
  const strongest = [...rules].sort((a, b) => b.points - a.points)[0];
  if (RANK[after] > RANK[before]) return strongest?.message ?? reasons[0] ?? "";
  return reasons[0] ?? "Your new rules no longer stop it.";
}

const empty = (): Record<Decision, number> => ({ ALLOW: 0, HOLD: 0, BLOCK: 0 });

export function previewPolicy(
  proposed: OwnerPolicy,
  verdicts: readonly Verdict[],
  ledgerAt: (moment: string) => LedgerSnapshot,
  options: { days: number; now: Date },
): PolicyPreview {
  const policy = OwnerPolicySchema.parse(proposed);
  const since = options.now.getTime() - options.days * 86_400_000;
  const replayed = verdicts.filter((verdict) => verdict.mode === "pay" && Date.parse(verdict.createdAt) >= since);
  const counts = { before: empty(), after: empty() };
  const changed: PolicyChange[] = [];
  for (const verdict of replayed) {
    const kept = verdict.signals.filter((signal) => signal.detector !== "policy");
    const known = verdict.signals.some((signal) => signal.code === "KNOWN_PAYEE");
    const request = { payee: verdict.payee, chain: verdict.chain, asset: verdict.asset, amount: verdict.amount } as PaymentRequest;
    // The budget is measured as it stood just before this payment, not with what came after.
    const ledger = ledgerAt(verdict.createdAt);
    const rules = policySignals(request, policy, ledger, new Date(verdict.createdAt), known);
    const outcome = decide([...kept, ...rules]);
    counts.before[verdict.decision] += 1;
    counts.after[outcome.decision] += 1;
    if (outcome.decision !== verdict.decision) {
      changed.push({
        verdictId: verdict.verdictId,
        createdAt: verdict.createdAt,
        payee: verdict.payee,
        amount: verdict.amount,
        asset: verdict.asset,
        before: verdict.decision,
        after: outcome.decision,
        because: becauseOf(verdict.decision, outcome.decision, rules, outcome.reasons),
      });
    }
  }
  return { days: options.days, checked: replayed.length, changed, counts };
}
