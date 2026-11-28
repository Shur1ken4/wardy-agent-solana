// The owner's phone: Wardy, the payments waiting for you, and one big Freeze. Made for a Seeker, and for one thumb.
// Paired once with a link from the dashboard (the owner credential rides in the # part, which browsers never send).
import { useCallback, useEffect, useState } from "react";
import type { Verdict } from "@wardy-agent/core";
import { PhoneWallet } from "../components/PhoneWallet";
import { WardyMascot, type WardyMood } from "../components/WardyMascot";
import { useWatchAlerts } from "../components/WatchtowerPanel";
import { api, type Health, OFFLINE_OWNER_CREDENTIAL, savedCredential, setApiCredential, type Stats } from "../lib/api";
import { formatAmount, lookalikeSignal, payeeParts } from "../lib/format";

const PHONE_KEY = "wardy-agent-phone-credential";
const POLL_MS = 3000;

export function readPairing(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("pair");
  return token && token.length <= 256 ? token : null;
}

function storedCredential(): string | null {
  try {
    return localStorage.getItem(PHONE_KEY);
  } catch {
    return null;
  }
}

function storeCredential(value: string | null) {
  try {
    if (value) localStorage.setItem(PHONE_KEY, value);
    else localStorage.removeItem(PHONE_KEY);
  } catch {
    // Storage blocked: the phone just asks to pair again next time.
  }
}

interface Hold {
  verdict: Verdict;
  expiresAt: string;
}

export interface PhoneState {
  frozen: boolean;
  holds: number;
  /** The newest verdict, if it was a BLOCK in the last minute. */
  justBlocked: boolean;
  busy: boolean;
}

/** Wardy's mood and line, from the vault's state. One sentence, never more. */
export function wardySays(state: PhoneState, stats: Stats | null): { mood: WardyMood; line: string } {
  if (state.frozen) return { mood: "sleepy", line: "Frozen. Nothing can leave the vault." };
  if (state.busy) return { mood: "eating", line: "On it." };
  if (state.justBlocked) return { mood: "alarmed", line: "I just stopped a payment. Your money's safe." };
  if (state.holds > 0) return { mood: "worried", line: state.holds === 1 ? "One payment needs you." : `${state.holds} payments need you.` };
  const checked = stats?.checkedToday ?? 0;
  return { mood: "happy", line: checked > 0 ? `All quiet. I checked ${checked} payment${checked === 1 ? "" : "s"} today.` : "All quiet. Nothing to do." };
}

function Payee({ verdict }: { verdict: Verdict }) {
  const signal = lookalikeSignal(verdict.signals);
  const lookalikeOf = typeof signal?.evidence.lookalikeOf === "string" ? signal.evidence.lookalikeOf : undefined;
  return (
    <span className="mono phone-payee" title={verdict.payee}>
      {payeeParts(verdict.payee, lookalikeOf, signal?.evidence.differingPositions).map((part, index) =>
        part.differs ? <mark key={index} className="diff">{part.text}</mark> : <span key={index}>{part.text}</span>,
      )}
    </span>
  );
}

function HoldCard({ hold, onDecide }: { hold: Hold; onDecide: (id: string, action: "approve" | "reject") => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const decide = (action: "approve" | "reject") => {
    setBusy(true);
    void onDecide(hold.verdict.verdictId, action).finally(() => setBusy(false));
  };
  return (
    <article className="phone-card">
      <div className="phone-amount">{formatAmount(hold.verdict.amount, hold.verdict.asset)}</div>
      <Payee verdict={hold.verdict} />
      <p className="phone-why">{hold.verdict.reasons[0]}</p>
      <div className="phone-actions">
        <button type="button" className="btn btn-reject" disabled={busy} onClick={() => decide("reject")}>Reject</button>
        <button type="button" className="btn btn-approve" disabled={busy} onClick={() => decide("approve")}>Approve</button>
      </div>
    </article>
  );
}

export function Phone() {
  const [credential, setCredential] = useState<string | null>(() => readPairing(window.location.hash) ?? storedCredential());
  const [health, setHealth] = useState<Health | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [justBlocked, setJustBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chainLink, setChainLink] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A pairing link is used once, then wiped from the address bar.
  useEffect(() => {
    const paired = readPairing(window.location.hash);
    if (paired) {
      storeCredential(paired);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const nextHealth = await api.health();
      setHealth(nextHealth);
      let owner = credential ?? (nextHealth.mode === "offline" && !nextHealth.hosted ? OFFLINE_OWNER_CREDENTIAL : null);
      // On the public server: the sandbox this tab's dashboard made, or a sandbox of the phone's own, so a visitor who
      // opens the phone page first still gets something to play with.
      if (nextHealth.hosted) {
        setApiCredential(owner ?? savedCredential());
        const works = (owner ?? savedCredential()) ? await api.stats().then(() => true, () => false) : false;
        owner = works ? (owner ?? savedCredential()) : (await api.sandbox()).ownerToken;
        if (owner !== credential) {
          storeCredential(owner);
          setCredential(owner);
        }
      }
      setApiCredential(owner);
      if (!owner) return;
      const [approvals, nextStats, recent] = await Promise.all([api.approvals(), api.stats(), api.verdicts(1)]);
      setHolds(approvals.approvals);
      setStats(nextStats);
      const latest = recent.verdicts[0];
      setJustBlocked(Boolean(latest && latest.decision === "BLOCK" && Date.now() - Date.parse(latest.createdAt) < 60_000));
      setError(null);
    } catch (caught) {
      setError((caught as Error).message);
    }
  }, [credential]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const decide = async (id: string, action: "approve" | "reject") => {
    try {
      const { approvalUrl } = await api.approvalLink(id);
      const fragment = new URLSearchParams(new URL(approvalUrl).hash.slice(1));
      const token = fragment.get("token") ?? "";
      const tenant = fragment.get("t") ?? undefined;
      await api.decideHold(id, action, token, tenant);
      await refresh();
    } catch (caught) {
      setError((caught as Error).message);
    }
  };

  const setFrozen = async (frozen: boolean) => {
    setBusy(true);
    try {
      const answer = (await (frozen ? api.freeze() : api.unfreeze())) as { frozen: boolean; chain?: { url?: string; note?: string } };
      setChainLink(answer.chain?.url ?? null);
      setNotice(answer.chain?.note ?? null);
      await refresh();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const frozen = Boolean(health?.frozen);
  const needsPairing = health !== null && health.mode !== "offline" && !credential;
  // Only once the phone has really loaded the owner's data, so its first request already carries the credential.
  const alerts = useWatchAlerts(stats !== null && !needsPairing, true);
  const fresh = alerts.find((alert) => alert.severity === "critical" && Date.now() - Date.parse(alert.at) < 3_600_000);
  const said = wardySays({ frozen, holds: holds.length, justBlocked, busy }, stats);
  // A fresh critical alert outranks everything but a freeze: the owner should see it first.
  const { mood, line } = fresh && !frozen ? { mood: "alarmed" as const, line: fresh.title } : said;

  return (
    <main className="phone" id="main">
      <header className="phone-top">
        <span className="phone-brand">Wardy Agent</span>
        <span className="phone-mode">{health?.mode === "devnet" ? "Solana devnet" : health?.mode === "offline" ? "Demo" : ""}</span>
      </header>

      <section className="phone-hero" aria-live="polite">
        <WardyMascot mood={mood} size={132} />
        <p className="phone-line">{needsPairing ? "Open the pairing link from your dashboard to connect this phone." : line}</p>
      </section>

      {holds.length > 0 ? (
        <section className="phone-list" aria-label="Payments waiting for you">
          {holds.map((hold) => (
            <HoldCard key={hold.verdict.verdictId} hold={hold} onDecide={decide} />
          ))}
        </section>
      ) : null}

      {error ? <p className="note note-error phone-error" role="alert">{error}</p> : null}

      <PhoneWallet frozen={frozen} onChange={(note) => { setChainLink(note.url ?? null); setNotice(note.text); void refresh(); }} />

      <footer className="phone-bottom">
        {notice ? <p className="phone-notice">{notice}</p> : null}
        {chainLink ? (
          <a className="link phone-chain" href={chainLink} target="_blank" rel="noreferrer">
            {frozen ? "Frozen on Solana" : "Open on Solana"} ↗
          </a>
        ) : null}
        <button
          type="button"
          className={`btn btn-block phone-freeze ${frozen ? "phone-unfreeze" : ""}`}
          disabled={busy || needsPairing || !health}
          onClick={() => void setFrozen(!frozen)}
        >
          {frozen ? "Unfreeze" : "Freeze everything"}
        </button>
      </footer>
    </main>
  );
}
