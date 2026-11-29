# Strategy: who we serve, what we build next, how it pays

Written 2026-11-23. Facts are from the pages linked; numbers marked *(from a research summary)* weren't checked here.

## 1. What the Solana Foundation asks for

[Request for Startups, "Security for the agentic age"](https://solana.com/request-for-startups#agentic-security), point
of view from Robert Chen (founder, OtterSec), read on solana.com on 2026-11-23:

> Build tools for security teams facing threats across their systems, beyond smart contract code alone. [...] Pick a
> concrete defensive workflow and make it faster to detect, investigate, or contain a threat.

Starting points it lists:

1. Help teams **investigate suspicious transaction patterns continuously**.
2. Build a **firewall with explicit, reviewable intervention policies**.
3. **Trace fund movements** and make **incident response** easier to coordinate.

Apply to the Solana Builder Program (grants, go-to-market, credits) "once there is something to show". Grant sizes and
deadlines aren't published. A build challenge is "coming next".

## 2. Our one defensive workflow

> **Stop an AI agent from paying a fake bill, and contain it in one tap if something gets through.**

| RFS starting point | What we already have | The gap, and what closes it |
|---|---|---|
| 2. Firewall with explicit, reviewable policies | Vault program on Solana; open rules (`docs/RULES.md`); signed verdicts; hash-chained audit log; owner approval on the phone | Policies aren't reviewable *before* they bite. **Build: a Policy page that shows every rule in plain words and replays the last 30 days against a changed rule ("this would have held 3 payments, blocked 1").** |
| 1. Investigate suspicious patterns continuously | Every payment checked; poisoned addresses, repeats, price jumps; Wardy Network across owners | We only see payments that come through us. **Build: a watchtower on the vault and the owner's wallets that alerts on anything that didn't (a new token approval, an outflow, a drain), and an early warning when many agents see one payee's address change at once (a hacked company).** |
| 3. Trace funds, coordinate incident response | Freeze on Solana; audit log; network reports | No "what now" after a loss. **Build: an Incident button: freeze, trace where the money went (a few hops on chain), and export one evidence pack (signed verdicts, audit chain, transactions) to send to an exchange or the Solana Incident Response Network.** |

These three make the demo a full security workflow (prevent, detect, contain, trace) rather than a filter.

## 3. The market and the gaps

- **Agent payments are real on Solana.** [Pay.sh](https://solana.com/news/solana-foundation-launches-pay-sh-in-collaboration-with-google-cloud)
  (Solana Foundation + Google Cloud, May 2026) lets agents pay for APIs per call in USDC over x402.
- **Spending limits are already a commodity:** Coinbase AgentKit, Crossmint, Privy, Turnkey, Cobo, Circle, and a dozen
  hackathon vaults. "A daily limit" is not a product.
- **The closest company:** [t54 Labs](https://github.com/t54-labs/x402-secure) ($5M seed; live on Solana): a hosted risk
  engine fed with the agent's reasoning, aimed at liability and disputes. Its scoring is closed.
- **Category money:** $435M across 12 enterprise agent security and governance rounds, Apr to Sep 2026 *(from a research
  summary)*. Mostly enterprise and not Solana-specific.

**Gaps nobody closes, which we do or can:**

1. The agent **can't** skip the check (no key), and the **chain** enforces caps, one payment per invoice, flags and
   freeze, even against our own server.
2. Knowing who **this owner** really paid: the only way to catch a first-time poisoned address.
3. **Open, testable rules** with a published list of misses. A security team can review them; a black box can't be.
4. **After** a loss: freeze, trace, evidence pack. Firewalls stop at "blocked".
5. A **neutral layer** across wallets and x402, not tied to one wallet vendor.

## 3b. What Web3 security companies do, and what we take from them

Read 2026-11-23, from vendor pages and comparisons (vendor claims, not tested by us).

| Pattern | Who does it | What we build from it | Doable for us? |
|---|---|---|---|
| **Screening** a counterparty before transacting: sanctions, hacks, scams | [Elliptic](https://www.elliptic.co/products/) Lens, Chainalysis KYT, [Merkle Science](https://www.merklescience.com/blog/new-capabilities-in-risk-and-compliance) Compass | A sanctions check on every payee, from the public OFAC list of crypto addresses, plus our own Wardy Network. Optional later: their APIs as a paid data source | Yes, the public list is free |
| **Continuous monitoring and watchlists**: alert when an address's status changes | Merkle Science Compass, Elliptic Navigator | **Watchtower:** re-check every payee you've paid; if one is later flagged, or many agents see its address change, alert and hold | Yes |
| **Investigation and tracing**: follow funds across wallets | Elliptic Investigator, Merkle Science Tracker, Chainalysis Reactor | **Trace** in the Incident screen: two hops of where the money went (built 2026-11-23) | Yes, small scale. Their address clustering and labels are a data moat we won't copy |
| **Automated response**: detect, then pause or block within seconds | [Hypernative](https://hypernative.io/products/onchain-monitoring), Chainalysis Hexagate, [Forta](https://forta.org/blog/preventing-smart-contract-exploits-with-automatic-pausing) | **Auto-freeze rules**: e.g. three BLOCKs in ten minutes, or a decoy key used, freezes the vault on Solana by itself | Yes, the freeze already exists |
| **Case management and reports** for compliance teams | Merkle Science Compass, Elliptic | **Evidence pack**: signed verdicts, audit chain, transactions and trace, in one file | Yes |

**Where we stand among them:** they serve exchanges, banks and investigators, mostly *after* money moved, and their
pricing is sales-led. We sit *inside* an agent's payment path, *before* money moves, for small teams, with open rules.
Their data could become one of our inputs later; their clustering is not something to rebuild.

## 4. Who we sell to (ICP)

**Beachhead: small teams that let an agent spend real stablecoins on Solana.** AI-native startups and crypto shops
whose agents buy APIs, data and compute over x402 or Pay.sh, or trade and pay suppliers, with roughly $1k to $100k
sitting where an agent can reach it. The buyer is the founder or CTO; they feel the fear directly ("what if it gets
prompt-injected?") and can install one line this week.

**Next: teams with a security function.** Treasuries, trading desks and fintechs running agents. The buyer is the
security lead, which is exactly who the RFS describes. They pay for policies, monitoring, audit trails and incident
response.

**Channel partners, later:** agent wallet and platform providers (Crossmint, Squads, Swig, Solana Agent Kit) embedding
Wardy Agent as their "who and why" check.

**Not now:** consumers (that's the Wardy Seeker app's job), and x402 sellers.

**Outreach idea (Aleksandr's):** for each prospect, a small demo made for them: their agent, their APIs, a fake bill aimed
at their own supplier being stopped. The x402 demo seller makes these cheap: swap in their API's name and price.

## 5. How it makes money

**Not from volume, yet.** Agent payments are mostly fractions of a cent. A fee in basis points on that volume earns
almost nothing for the next year or two, and a payments firewall that takes a cut of every payment is a harder sell.

| Stream | How | When |
|---|---|---|
| **Per protected agent** | Free for one agent on devnet; paid tiers per agent per month (limits, phone approvals, Network) | First revenue |
| **Security plan for teams** | Policies, watchtower alerts, incident packs, audit exports; priced per organisation per year | Main revenue |
| **Pay-per-check** | Other agents pay a tiny USDC fee per `wardy_check` over x402 | Small, but it's distribution and a live demo |
| **Platform licence** | Wallets and agent platforms embed it; licence or revenue share | Later |
| **Grants** | Solana Builder Program, Solana Mobile Builder Grants, Superteam | Bridge only: grants aren't customers |

Prices to test in interviews, not to announce yet.

## 6. What could kill it, and the answer

| Risk | Answer |
|---|---|
| Nobody trusts a security tool built solo and by AI | Open rules and tests, published misses, beta label, devnet only; an outside audit and a security-minded advisor before real money |
| Wallet vendors add smarter checks | Stay neutral across wallets and x402; own the owner-history and incident features |
| Agent payment volume stays small | Sell to teams with real balances and a security budget first, not to volume |

## 7. Next steps

**Build, before Nov 29:** public server; Seeker app on a phone; then the Incident button (freeze, trace, evidence pack)
and the reviewable Policy page. Watchtower if time allows.

**Aleksandr:** 10 builder interviews ("how do you stop your agent overspending today? what happened when it went
wrong?"); apply to the Builder Program after the hackathon with the demo.
