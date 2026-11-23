// The Incident button: contain first, then gather what a responder needs. One call freezes payments (and the vault on
// Solana), lists what was paid, held and blocked in the window, traces where paid money went, checks the signed audit
// chain, and returns it all as one evidence pack. Nothing private is in it beyond what the owner already sees.
import type { PaymentService, VerdictView } from "@wardy-agent/core";

export interface TraceNode {
  wallet: string;
  amount?: string;
  tx?: string;
  at?: string;
  payments?: number;
  next: TraceNode[];
  stopped?: string;
}

export interface IncidentPack {
  kind: "wardy-agent-incident-pack";
  version: 1;
  generatedAt: string;
  window: { from: string; to: string; hours: number };
  containment: { frozen: true; chain?: { frozen: boolean; txHash?: string; url?: string; note?: string } };
  paid: IncidentPayment[];
  held: IncidentPayment[];
  blocked: IncidentPayment[];
  traces: { payee: string; trace: TraceNode | null; note?: string }[];
  audit: { valid: boolean; entries: number; signaturesChecked: number; problem?: unknown };
  vault?: unknown;
}

export interface IncidentPayment {
  verdictId: string;
  createdAt: string;
  payee: string;
  amount: string;
  asset: string;
  decision: string;
  riskScore: number;
  reason: string;
  status: string | null;
  txHash?: string;
  /** The verdict's ed25519 signature: anyone can check it with GET /v1/verdicts/:id/verify. */
  signature: string;
}

export interface IncidentDeps {
  service: PaymentService;
  chainFreeze?: (frozen: boolean) => Promise<{ frozen: boolean; txHash?: string; url?: string; note?: string }>;
  trace?: (wallet: string, since: Date) => Promise<TraceNode>;
  vault?: () => unknown;
  now?: () => Date;
}

const MAX_TRACED_PAYEES = 5;

function row(verdict: VerdictView): IncidentPayment {
  return {
    verdictId: verdict.verdictId,
    createdAt: verdict.createdAt,
    payee: verdict.payee,
    amount: verdict.amount,
    asset: verdict.asset,
    decision: verdict.decision,
    riskScore: verdict.riskScore,
    reason: verdict.reasons[0] ?? "",
    status: verdict.execution?.status ?? null,
    ...(verdict.execution?.txHash ? { txHash: verdict.execution.txHash } : {}),
    signature: verdict.signature,
  };
}

export async function runIncident(deps: IncidentDeps, hours: number): Promise<IncidentPack> {
  const now = deps.now?.() ?? new Date();
  const from = new Date(now.getTime() - hours * 3_600_000);

  // 1. Contain: nothing more can be paid, here or on chain.
  deps.service.freeze();
  const chain = deps.chainFreeze ? await deps.chainFreeze(true) : undefined;

  // 2. What happened in the window.
  const inWindow = deps.service
    .recentVerdicts(500)
    .filter((verdict) => verdict.mode === "pay" && Date.parse(verdict.createdAt) >= from.getTime());
  const paid = inWindow.filter((verdict) => verdict.execution?.status === "executed" || verdict.execution?.status === "uncertain").map(row);
  const held = inWindow.filter((verdict) => verdict.decision === "HOLD" && verdict.execution?.status !== "executed").map(row);
  const blocked = inWindow.filter((verdict) => verdict.decision === "BLOCK").map(row);

  // 3. Where paid money went, for the payees that got the most.
  const byPayee = new Map<string, number>();
  for (const payment of paid) byPayee.set(payment.payee, (byPayee.get(payment.payee) ?? 0) + Number(payment.amount));
  const payees = [...byPayee].sort((a, b) => b[1] - a[1]).slice(0, MAX_TRACED_PAYEES).map(([payee]) => payee);
  const traces: IncidentPack["traces"] = [];
  for (const payee of payees) {
    if (!deps.trace) {
      traces.push({ payee, trace: null, note: "Offline: there's no chain to trace." });
      continue;
    }
    try {
      traces.push({ payee, trace: await deps.trace(payee, from) });
    } catch {
      traces.push({ payee, trace: null, note: "Couldn't read the chain right now." });
    }
  }

  // 4. The record itself: is the audit chain intact?
  const audit = await deps.service.auditReport(1);
  return {
    kind: "wardy-agent-incident-pack",
    version: 1,
    generatedAt: now.toISOString(),
    window: { from: from.toISOString(), to: now.toISOString(), hours },
    containment: { frozen: true, ...(chain ? { chain } : {}) },
    paid,
    held,
    blocked,
    traces,
    audit: { valid: audit.valid, entries: audit.entries, signaturesChecked: audit.signaturesChecked, ...(audit.problem ? { problem: audit.problem } : {}) },
    ...(deps.vault?.() ? { vault: deps.vault() } : {}),
  };
}
