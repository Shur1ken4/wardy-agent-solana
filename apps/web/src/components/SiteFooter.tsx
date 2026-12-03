import { REPO, SECURITY_POLICY, TELEGRAM, TELEGRAM_HANDLE } from "../lib/contact";
import { Link } from "../lib/router";

/** Who's behind it and how to reach them, on every dashboard page. */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <p className="site-footer-name">Wardy Agent</p>
          <p className="note">A security layer for AI agent payments on Solana. Beta on devnet, not yet audited.</p>
        </div>
        <nav className="site-footer-links" aria-label="Footer">
          <Link className="link" to="/pricing">Pricing</Link>
          <Link className="link" to="/agents">Connect an agent</Link>
          <a className="link" href="/llms.txt" target="_blank" rel="noreferrer">llms.txt</a>
          <a className="link" href={REPO} target="_blank" rel="noreferrer">GitHub</a>
          <a className="link" href={SECURITY_POLICY} target="_blank" rel="noreferrer">Security</a>
          <a className="link" href={TELEGRAM} target="_blank" rel="noreferrer">Contact: {TELEGRAM_HANDLE} on Telegram</a>
        </nav>
      </div>
    </footer>
  );
}
