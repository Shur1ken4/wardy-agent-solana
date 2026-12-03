import { Page } from "../components/parts";
import { REPO, SECURITY_POLICY, TELEGRAM, TELEGRAM_HANDLE } from "../lib/contact";
import { Link } from "../lib/router";

interface Plan {
  name: string;
  price: string;
  per?: string;
  who: string;
  points: string[];
  now?: boolean;
}

// Prices after the beta are plans, not offers: nothing is sold until the vault is audited and on mainnet.
const PLANS: Plan[] = [
  {
    name: "Design partner",
    price: "Free",
    per: "during the beta",
    who: "The first 10 teams whose agents pay for things on Solana.",
    points: ["A demo built on your own agent and payees", "Help wiring it into your stack", "A direct line to the founder", "In return: your honest feedback"],
    now: true,
  },
  {
    name: "Builder",
    price: "$49",
    per: "a month, planned",
    who: "Small teams with agents in production.",
    points: ["50,000 checks a month, then $0.001 a check", "Approvals and alerts on your phone", "Incident button and evidence pack", "The Wardy Network"],
  },
  {
    name: "Team",
    price: "$299",
    per: "a month, planned",
    who: "Teams with real money in agent wallets.",
    points: ["Several agents and owners", "Policy preview against past payments", "Signed audit log export", "Priority help"],
  },
  {
    name: "Platform",
    price: "Let's talk",
    who: "Agent wallets, gateways and marketplaces that want the check built in.",
    points: ["Per wallet or revenue share", "Your brand, our checks", "Shared scam reports across your users"],
  },
];

const QUESTIONS: [string, string][] = [
  ["Do you hold my money?", "No. Your USDC sits in a vault program on Solana that you own. Wardy Agent can only ask it to pay, inside the caps you set, and you can freeze it or withdraw at any time."],
  ["Is it ready for real money?", "Not yet. It runs on Solana devnet with test money and hasn't been audited. Design partners help us get it to an audit and mainnet."],
  ["What does a check cost us to run?", "Almost nothing: the checks are rules, not AI calls, and answer in milliseconds. That's why checks can be cheap even for tiny payments."],
  ["What if it blocks a payment that was fine?", "A false block is a failure for us too. It's a HOLD you can approve from your phone, and the honest-payment pass rate is a number we publish."],
];

export function Pricing() {
  return (
    <Page>
      <header className="page-head">
        <p className="eyebrow">Pricing</p>
        <h1 className="page-title">Free while we're in beta. Built to stay cheap.</h1>
        <p className="page-lead">
          Agent payments are often a cent or less, so a check has to cost far less than that. During the beta, design partners use Wardy Agent for free and shape what it becomes.
        </p>
        <div className="hero-actions">
          <a className="btn btn-primary" href={TELEGRAM} target="_blank" rel="noreferrer">Become a design partner</a>
          <Link className="btn btn-secondary" to="/agents">Try it now, free</Link>
        </div>
        <p className="note" style={{ marginTop: 12 }}>Write to {TELEGRAM_HANDLE} on Telegram: what your agent pays for, and on which chain. We answer within a day.</p>
      </header>

      <div className="pricing-grid section">
        {PLANS.map((plan) => (
          <section key={plan.name} className={`card card-pad plan${plan.now ? " plan-now" : ""}`}>
            <div className="plan-head">
              <h2 className="block-title">{plan.name}</h2>
              {plan.now ? <span className="badge badge-plain">Open now</span> : null}
            </div>
            <p className="plan-price">
              {plan.price}
              {plan.per ? <span className="plan-per"> {plan.per}</span> : null}
            </p>
            <p className="note">{plan.who}</p>
            <ul className="plan-points">
              {plan.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="section card card-pad">
        <h2 className="block-title">Start today, without talking to anyone</h2>
        <dl className="facts">
          <dt>In your browser</dt>
          <dd>Your own sandbox with test money: <Link className="link" to="/">Play demo traffic</Link>, or run the <Link className="link" to="/attack-lab">Attack Lab</Link>.</dd>
          <dt>In your agent</dt>
          <dd>
            <code>npx -y @wardy-agent/mcp</code> for Claude, Cursor or any MCP client, or the Solana Agent Kit plugin <code>@wardy-agent/agent-kit</code>. <Link className="link" to="/agents">Setup</Link>
          </dd>
          <dt>On your machine</dt>
          <dd>
            The whole thing is open source: <a className="link" href={REPO} target="_blank" rel="noreferrer">GitHub</a>, MIT license.
          </dd>
        </dl>
      </section>

      <section className="section">
        <h2 className="block-title">Questions</h2>
        <div className="faq">
          {QUESTIONS.map(([question, answer]) => (
            <details key={question} className="card card-pad">
              <summary>{question}</summary>
              <p className="note" style={{ marginTop: 10 }}>{answer}</p>
            </details>
          ))}
        </div>
        <p className="note" style={{ marginTop: 14 }}>
          Found a security problem? Please report it privately: <a className="link" href={SECURITY_POLICY} target="_blank" rel="noreferrer">security policy</a>.
        </p>
      </section>
    </Page>
  );
}
