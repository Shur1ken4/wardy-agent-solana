// Something went wrong. One button: freeze everything, see what was paid, see where it went, and save the evidence.
// Contain first, then investigate, the order a security team works in.
import { useState } from "react";
import { api, type IncidentPack, type IncidentTraceNode } from "../lib/api";
import { formatAmount, txUrl } from "../lib/format";
import { useDashboard } from "../lib/dashboard";
import { ErrorNote, Page } from "../components/parts";

const short = (value: string) => (value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value);

function Trace({ node, mode }: { node: IncidentTraceNode; mode: string | undefined }) {
  const link = node.tx ? txUrl(mode, "solana-vault", node.tx) : null;
  return (
    <li>
      <span className="mono">{short(node.wallet)}</span>
      {node.amount ? <span className="incident-amount"> received {node.amount}{node.payments ? ` in ${node.payments} payments` : ""}</span> : null}
      {link ? (
        <>
          {" "}
          <a className="link" href={link} target="_blank" rel="noreferrer">tx ↗</a>
        </>
      ) : null}
      {node.stopped && node.stopped !== "hop limit" ? <span className="muted"> · {node.stopped}</span> : null}
      {node.next.length > 0 ? (
        <ul className="incident-tree">
          {node.next.map((child, index) => (
            <Trace key={`${child.wallet}-${index}`} node={child} mode={mode} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function download(pack: IncidentPack) {
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `wardy-agent-incident-${pack.generatedAt.replace(/[:.]/g, "-")}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function Incident() {
  const { health, setFrozen } = useDashboard();
  const [pack, setPack] = useState<IncidentPack | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mode = health?.mode;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      setPack(await api.incident());
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <header className="page-head">
        <h1 className="page-title">Incident</h1>
        <p className="page-lead">Think an agent was tricked? Freeze first, then see what was paid and where it went.</p>
      </header>

      {!pack ? (
        <section className="card card-pad incident-start">
          <button type="button" className="btn btn-block phone-freeze" disabled={busy} onClick={() => void start()}>
            {busy ? "Freezing and gathering evidence" : "Freeze and investigate"}
          </button>
          <p className="note">Stops every payment at once{mode === "devnet" ? ", and freezes the vault on Solana" : ""}. You can unfreeze afterwards.</p>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
        </section>
      ) : (
        <div className="incident-steps">
          <section className="card card-pad">
            <h2 className="block-title">1. Contained</h2>
            <p className="statement">Every payment is frozen.</p>
            {pack.containment.chain?.url ? (
              <p className="note"><a className="link" href={pack.containment.chain.url} target="_blank" rel="noreferrer">Vault frozen on Solana ↗</a></p>
            ) : pack.containment.chain?.note ? <p className="note">{pack.containment.chain.note}</p> : null}
          </section>

          <section className="card card-pad">
            <h2 className="block-title">2. Paid in the last {pack.window.hours} hours</h2>
            {pack.paid.length === 0 ? <p className="note">Nothing was paid.</p> : null}
            <ul className="incident-list">
              {pack.paid.map((payment) => {
                const link = txUrl(mode, "solana-vault", payment.txHash);
                return (
                  <li key={payment.verdictId}>
                    <strong>{formatAmount(payment.amount, payment.asset)}</strong> to <span className="mono">{short(payment.payee)}</span>
                    {link ? <> <a className="link" href={link} target="_blank" rel="noreferrer">tx ↗</a></> : null}
                  </li>
                );
              })}
            </ul>
            <p className="note">{pack.blocked.length} blocked and {pack.held.length} held in the same time.</p>
          </section>

          <section className="card card-pad">
            <h2 className="block-title">3. Where the money went</h2>
            {pack.traces.length === 0 ? <p className="note">Nothing to trace.</p> : null}
            {pack.traces.map((entry) =>
              entry.trace ? (
                <ul key={entry.payee} className="incident-tree">
                  <Trace node={entry.trace} mode={mode} />
                </ul>
              ) : (
                <p key={entry.payee} className="note"><span className="mono">{short(entry.payee)}</span>: {entry.note}</p>
              ),
            )}
          </section>

          <section className="card card-pad">
            <h2 className="block-title">4. Evidence</h2>
            <p className="statement">{pack.audit.valid ? `Audit chain intact: ${pack.audit.entries} entries, ${pack.audit.signaturesChecked} signatures checked.` : "The audit chain doesn't verify. Keep this pack."}</p>
            <div className="row-actions" style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-primary" onClick={() => download(pack)}>Save evidence pack</button>
              <button type="button" className="btn btn-secondary" onClick={() => void setFrozen(false)}>Unfreeze when safe</button>
            </div>
            <p className="note" style={{ marginTop: 10 }}>Signed decisions, the audit chain, transactions and the trace, in one file for an exchange or an incident team.</p>
          </section>
        </div>
      )}
    </Page>
  );
}
