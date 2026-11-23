// Change a rule and see, before it's applied, what it would have done to your agents' last 30 days of payments.
// Only your rules are replayed: every other finding stays as it was.
import { useEffect, useState } from "react";
import { api, type PolicyPreviewResult } from "../lib/api";
import { formatAmount } from "../lib/format";

interface Rules {
  maxPerPayment: string;
  dailyBudget: string;
  approvalThreshold: string;
  askForNewPayees: boolean;
}

const short = (value: string) => (value.length > 14 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value);

export function PolicyPreview({ current, onApplied }: { current: Rules; onApplied: () => void }) {
  const [draft, setDraft] = useState<Rules>(current);
  const [preview, setPreview] = useState<PolicyPreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDraft(current), [current.maxPerPayment, current.dailyBudget, current.approvalThreshold, current.askForNewPayees]);

  const field = (key: "maxPerPayment" | "dailyBudget" | "approvalThreshold", label: string) => (
    <label className="field field-small">
      <span className="eyebrow">{label}</span>
      <input
        className="input"
        inputMode="decimal"
        value={draft[key]}
        onChange={(event) => {
          setDraft({ ...draft, [key]: event.target.value.trim() });
          setPreview(null);
        }}
      />
    </label>
  );

  const run = async (apply: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (apply) {
        await api.applyPolicy(draft);
        setPreview(null);
        onApplied();
      } else {
        setPreview(await api.previewPolicy(draft));
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const unchanged =
    draft.maxPerPayment === current.maxPerPayment &&
    draft.dailyBudget === current.dailyBudget &&
    draft.approvalThreshold === current.approvalThreshold &&
    draft.askForNewPayees === current.askForNewPayees;

  return (
    <section className="card card-pad">
      <h2 className="block-title">Change a rule, see the effect first</h2>
      <div className="policy-fields">
        {field("maxPerPayment", "Most for one payment")}
        {field("dailyBudget", "Most in one day")}
        {field("approvalThreshold", "Ask you above")}
        <label className="check">
          <input
            type="checkbox"
            checked={draft.askForNewPayees}
            onChange={(event) => {
              setDraft({ ...draft, askForNewPayees: event.target.checked });
              setPreview(null);
            }}
          />
          <span>Ask before paying someone new</span>
        </label>
      </div>
      <div className="row-actions" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-secondary" disabled={busy || unchanged} onClick={() => void run(false)}>Preview last 30 days</button>
        <button type="button" className="btn btn-primary" disabled={busy || unchanged || !preview} onClick={() => void run(true)}>Apply</button>
      </div>
      {error ? <p className="note note-error" role="alert">{error}</p> : null}
      {preview ? (
        <div className="policy-preview" aria-live="polite">
          <p className="statement">
            {preview.changed.length === 0
              ? `No difference: all ${preview.checked} payments would get the same answer.`
              : `${preview.changed.length} of ${preview.checked} payments would get a different answer.`}
          </p>
          <ul className="incident-list">
            {preview.changed.slice(0, 8).map((change) => (
              <li key={change.verdictId}>
                <strong>{formatAmount(change.amount, change.asset)}</strong> to <span className="mono">{short(change.payee)}</span>: {change.before} → <strong>{change.after}</strong>
                <div className="muted small">{change.because}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="note" style={{ marginTop: 10 }}>Every change is written to the audit chain. On Solana, the vault keeps its own caps, so a rule here can't go above them.</p>
    </section>
  );
}
