import { Page } from "../components/parts";
import { PolicyPreview } from "../components/PolicyPreview";
import { useDashboard } from "../lib/dashboard";
import { assetLabel } from "../lib/format";

function Rule({ label, value }: { label: string; value: string }) {
  return (
    <li className="rule">
      <span>{label}</span>
      <span className="rule-value">{value}</span>
    </li>
  );
}

export function Policy() {
  const { policy, health, frozen, refresh } = useDashboard();
  const rules = policy?.policy;
  return (
    <Page>
      <header className="page-head">
        <p className="eyebrow">Policy</p>
        <h1 className="page-title">The rules your agents can't change.</h1>
        <p className="page-lead">Every payment follows them. Agents can't reach them, and no invoice can talk past them. Change one and see the effect before it applies.</p>
      </header>
      <div className="policy-grid section">
        <section className="card">
          {rules ? (
            <ul className="rules">
              <Rule label="Most for one payment" value={rules.maxPerPayment} />
              <Rule label="Most in one day" value={rules.dailyBudget} />
              <Rule label="Ask you above" value={rules.approvalThreshold} />
              <Rule label="Allowed assets" value={rules.allowedAssets.map(assetLabel).join(", ")} />
              <Rule label="Payees you've never paid" value={rules.askForNewPayees ? "Ask you first" : "Checked, then paid"} />
              <Rule label="Payments right now" value={frozen ? "Frozen" : "Running"} />
            </ul>
          ) : (
            <p className="card-pad muted">Loading the rules.</p>
          )}
          {rules ? <p className="note rules-note">Amounts are in USDC. The vault on Solana holds its own copy of the caps.</p> : null}
        </section>
        <div style={{ display: "grid", gap: 14 }}>
          {rules ? (
            <PolicyPreview
              current={{ maxPerPayment: rules.maxPerPayment, dailyBudget: rules.dailyBudget, approvalThreshold: rules.approvalThreshold, askForNewPayees: rules.askForNewPayees }}
              onApplied={() => void refresh()}
            />
          ) : null}
          <section className="card card-pad">
            <div className="tile-label">Who can spend</div>
            <p className="statement" style={{ marginTop: 8 }}>{policy?.whoCanSpend ?? "Wardy Agent only"}</p>
            <p className="note" style={{ marginTop: 10 }}>Worker agents hold no keys. The vault pays only with Wardy Agent's signature, so they can't skip the check.</p>
          </section>
          <section className="card card-pad">
            <h2 className="block-title">Custody provider</h2>
            <dl className="facts">
              <dt>Provider</dt>
              <dd className="mono">{policy?.provider ?? health?.provider ?? ""}</dd>
              <dt>Mode</dt>
              <dd>{health?.mode === "offline" ? "Offline: a mock ledger, so no real money exists here" : health?.mode === "devnet" ? "Solana devnet: test money" : ""}</dd>
              <dt>Owner</dt>
              <dd className="mono">{policy?.ownerId ?? ""}</dd>
            </dl>
            <p className="note" style={{ marginTop: 12 }}>The vault program enforces the caps, one payment per invoice, and the Wardy Network's flags. Wardy Agent checks who is being paid.</p>
          </section>
        </div>
      </div>
    </Page>
  );
}
