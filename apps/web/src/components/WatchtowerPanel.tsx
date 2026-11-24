// What the watchtower noticed between payments. Newest first, one line each, and what Wardy Agent already did.
import { useEffect, useState } from "react";
import { api, liveFeed, type WatchAlert } from "../lib/api";
import { Link } from "../lib/router";

// Alerts arrive on the live feed within a second. Asking now and then is only a backup, for a feed that dropped.
const BACKUP_POLL_MS = 30_000;
const ALERT_EVENT = "wardy-agent-alert";

/** The dashboard's live feed hands each new alert here, for every screen that shows alerts. */
export function announceAlert(alert: WatchAlert): void {
  window.dispatchEvent(new CustomEvent<WatchAlert>(ALERT_EVENT, { detail: alert }));
}

export function addAlert(list: readonly WatchAlert[], alert: WatchAlert): WatchAlert[] {
  return list.some((known) => known.id === alert.id) ? [...list] : [alert, ...list];
}

/**
 * `ownFeed`: open a live feed for alerts here. The phone does, because it has no dashboard feed; the dashboard
 * already has one and announces alerts from it.
 */
export function useWatchAlerts(enabled: boolean, ownFeed = false): WatchAlert[] {
  const [alerts, setAlerts] = useState<WatchAlert[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const load = () =>
      api.watchtower().then(
        (answer) => {
          if (!stopped) setAlerts(answer.alerts);
        },
        () => undefined,
      );
    void load();
    const timer = setInterval(() => void load(), BACKUP_POLL_MS);
    const onAlert = (event: Event) => setAlerts((list) => addAlert(list, (event as CustomEvent<WatchAlert>).detail));
    window.addEventListener(ALERT_EVENT, onAlert);
    const feed = new AbortController();
    if (ownFeed) {
      void (async () => {
        while (!feed.signal.aborted) {
          await liveFeed(
            ({ event, data }) => {
              if (event === "alert") announceAlert(data as WatchAlert);
            },
            feed.signal,
            () => void load(),
          ).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      })();
    }
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener(ALERT_EVENT, onAlert);
      feed.abort();
    };
  }, [enabled, ownFeed]);
  return alerts;
}

const ago = (at: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
};

export function WatchtowerPanel({ enabled }: { enabled: boolean }) {
  const alerts = useWatchAlerts(enabled);
  const [checking, setChecking] = useState(false);
  return (
    <section className="card card-pad watchtower" aria-label="Watchtower">
      <div className="watchtower-head">
        <h2 className="block-title">Watchtower</h2>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          disabled={checking || !enabled}
          onClick={() => {
            setChecking(true);
            void api.watchtowerCheck().finally(() => setChecking(false));
          }}
        >
          {checking ? "Looking" : "Look now"}
        </button>
      </div>
      {alerts.length === 0 ? (
        <p className="note">Watching your payees and your vault. Nothing to report.</p>
      ) : (
        <ul className="watch-list">
          {alerts.slice(0, 6).map((alert) => (
            <li key={alert.id} className={`watch-alert watch-${alert.severity}`}>
              <div className="watch-title">
                <strong>{alert.title}</strong> <span className="muted small">{ago(alert.at)}</span>
              </div>
              <div className="small">{alert.detail}</div>
              <div className="small muted">
                {alert.action ? <>{alert.action}. </> : null}
                {alert.link?.startsWith("https://") ? <a className="link" href={alert.link} target="_blank" rel="noreferrer">See it ↗</a> : null}
                {alert.severity === "critical" ? <> <Link className="link" to="/incident">Open Incident</Link></> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
