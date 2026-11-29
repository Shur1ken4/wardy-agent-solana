# Wardy Agent on Solana: plan

Started 2026-11-19. The NEAR project (`~/Near hackathon`) is untouched and stays that way.

**Status, 2026-11-20:** the port runs end to end. Vault program on devnet, engine and detectors on Solana, Wardy
Network flags on chain, dashboard, MCP, Attack Lab, README and CI. Next: see [FEATURES.md](FEATURES.md).

## The hackathon (checked on hack.dev3pack.xyz/faq, 2026-11-19)

| Fact | What it says |
|---|---|
| Event | Dev3pack Global Hackathon, "the largest Solana university hackathon", Nov 27-29 2026, online is fine |
| Who | "built for student teams". Solo is allowed, max 4 per team. **Aleksandr: are you a student? See question 1** |
| Deadline | Sunday Nov 29 (exact UTC hour appears in the dashboard after acceptance). Editable until then |
| Prizes | $10K+ Best App Overall on Solana; Seeker phones for Best Mobile App on Solana Mobile; Claude Pro for top 30 |
| Submit | name, one-liner, **program address (devnet is fine)**, images, **video under 3 min (strict, real demo)**, repo, live link |
| Judging | top 100, then code inspection, founder-market fit, live demo check. Signals: product clarity, real-world impact, demo, deployment, repo quality, **Solana/SDK depth** |
| Open source | mandatory |
| Building early | allowed: "Can I start building before the hackathon? Yes, ... the project must be related to Solana" |
| Old code | "Pre-existing code from your own Solana projects is allowed; be transparent in the README about what was built before vs. during." Our NEAR code is not a Solana project, so **ask in their Telegram** (question 3) |

## What Solana already has (READMEs read, not run)

Two kinds of projects, and nobody joins them:

| Kind | Examples | What they do | What they miss |
|---|---|---|---|
| **On-chain budget vaults** | [AgentGuard](https://github.com/davidweb3-ctrl/agentguard-protocol), [AgentSafe](https://github.com/0xNaezo/AgentSafe), [SolAgent Vault](https://github.com/HkSolDev/solagent-vault), [SkillGuard](https://github.com/VincenzoImp/skillguard) (Android approvals) | Caps, allowlists, pause, Blink or phone approval | Only "how much". A lookalike payee or a repeat invoice inside the cap goes through. An allowlist blocks the honest new supplier |
| **Pre-sign transaction checkers** | [solana-agent-firewall](https://github.com/winsznx/solana-agent-firewall), [solguard](https://github.com/mirahahmed3690/solguard) | Decode the transaction, ALLOW/DENY by policy | Advice only: the agent still holds the key and can ignore it. No memory of who you've paid, no shared list |
| **Wallet platforms** | Crossmint (on Squads), Swig roles, Squads spending limits, Coinbase AgentKit | Signing-layer limits | Same "how much" question |

Wider context: V12's review of x402 found the default client [had no spending limit before Aug 2026](https://labs.cloudsecurityalliance.org/research/csa-research-note-x402-agent-payment-sdk-flaws-20261025-csa/), and a Solana facilitator bug accepted a transaction that moved no tokens.

## The founder view (2026-11-19)

**Market.** Solana is where agents pay. The Solana Foundation's own [pay-kit](https://github.com/solana-foundation/pay-kit)
(x402 + MPP, nine languages, `pay` CLI) makes "an agent pays any API in USDC" one line of code. Its pitch includes
**"No chargebacks. Payments are final."** Great for sellers. For an agent that was tricked, it means the money is gone.

**Pain.** The 402 answer that tells the agent what to pay (amount, `pay_to`, mint) comes from the server being paid.
That's untrusted input, and the agent obeys it. A server can ask for the whole balance, send a lookalike address,
swap USDC for a fake mint, charge twice ("payment failed, retry"), or creep its price up. Caps don't see most of
this: every one of those can fit under a limit.

**Who buys first.** Developers who give an agent a USDC balance and let it call paid APIs (pay-kit, x402, MCP tools).
They need one line: wrap the pay call, get a verdict, sleep at night.

**One-liner.** *Stablecoins have no chargebacks. Wardy Agent is the check before the money leaves.*

**Why insanely better, not just different.** Every Solana competitor does one half:

| | Caps vaults (AgentGuard, AgentSafe, SolAgent Vault, SkillGuard) | Pre-sign checkers (solguard, solana-tx-firewall, SolShield) | **Wardy Agent** |
|---|---|---|---|
| Agent can skip the check | no | **yes** (advice only) | no |
| Knows who you've really paid (lookalike, duplicate, price creep) | no | no | **yes** |
| Same invoice paid twice | allowed | allowed | **refused by the chain** (receipt PDA per invoice) |
| Hidden approve / fake mint / drain | partly | yes | yes |
| Shared list of bad payees, with evidence, revocable | no | no | **yes, on chain** |
| Publishes its own misses and false blocks | no | no | **yes** |

**Entertaining.** A public "Rob the agent" page: a devnet vault with real test USDC sits behind Wardy. Anyone can
craft a malicious 402 response and try to make it pay. Every attempt shows up live with its verdict. If you get
through, you're on the wall of fame and we publish the miss. (This is the "Trick the shield" idea, rebuilt for Solana.)

## Our angle: two locks

> **Spending limits decide how much. Wardy Agent checks who, why, and what the transaction really does, and the chain refuses to pay without its signed verdict.**

1. **The brain (off chain)**: checks every payment and returns ALLOW / HOLD / BLOCK with a score and a short reason.
2. **The lock (on chain, Anchor program)**: a vault that pays out only when the transaction carries a valid Wardy verdict signature (ed25519 checked inside the program), *and* the hard caps hold, *and* the payee is not flagged in the Wardy Network. So:
   - the agent has no key that can move funds, and can't skip the check;
   - a hacked Wardy server still can't exceed the owner's caps or pay a flagged payee;
   - one tap on the owner's phone freezes the vault on chain.

Nobody in the list above does a verdict-gated vault. That is the "Solana depth" judges score.

## What it catches (the Attack Lab)

Kept from NEAR, rebuilt for Solana addresses:
- **Address poisoning lookalike**: same first/last characters as a payee you really paid (Solana's most common scam)
- **Duplicate invoice** to the right merchant, even "the first one failed"
- **Inflated price** from a known x402 endpoint
- **Brand-new payee** with no history
- **Instructions hidden in the invoice** (prompt injection), read privately

New, Solana-only:
- **Fake USDC**: right symbol, wrong mint
- **Hidden approval**: an `Approve`, `SetAuthority` or `CloseAccount` tucked into a "payment"
- **Full-balance drain**: a request for everything in the vault
- **Simulation mismatch**: the RPC simulation moves more than the invoice says
- **Token-2022 traps**: a mint with a permanent delegate or a transfer hook
- **Wrong-site sign-in**: a sign-in message for a domain that isn't the one the agent is using

Every attack runs twice, with and without Wardy, plus honest payments. The table shows the **honest pass rate** next to the block rate.

## Shared Wardy Network (on chain)

One PDA per flagged payee, holding: evidence hash, which detector families fired, reporter, timestamp, revoked flag.
Same rules as NEAR: no votes, two independent detector families or the owner's confirmation, the reporter can revoke. The vault program reads it directly.

## Phone (Seeker)

An Expo app with Seeker Connect: a list of HOLDs, approve or reject in one tap, and a big **Freeze** button that signs an on-chain freeze.
This puts us in the Best Mobile App race too. If time runs short, it falls back to a phone web page (still works on Seeker).

## Less text

Dashboard = three screens: **Live** (a feed of verdicts, one line each), **Attack Lab** (with vs without, as a big number), **Network**. Reasons are one sentence. Detail is one tap away, never on the first screen.

## The 3-minute video

0:00 an agent with $50 in a vault. 0:20 a malicious x402 API asks for the whole balance, then sends a fake-USDC invoice, then a hidden approval: three red BLOCKs, money doesn't move (shown on Solana Explorer). 1:10 a honest payment goes through. 1:30 a new payee goes to HOLD, the phone buzzes, approve. 2:00 the freeze button. 2:20 Attack Lab numbers. 2:40 the network: the payee another owner blocked is now refused for us.

## Build order (Nov 19 to 29)

| Days | Must |
|---|---|
| Nov 19-21 | Repo, Anchor program: vault, verdict check, caps, freeze, network registry. Tests on Surfpool/LiteSVM. Deploy to devnet |
| Nov 21-23 | Port the decision engine and detectors to Solana addresses; add the six Solana-only detectors |
| Nov 23-25 | API + MCP (`wardy_pay`, `wardy_check`), demo agent, malicious x402 server, Attack Lab |
| Nov 25-27 | Dashboard (three screens), Seeker app or phone page |
| Nov 27-28 | README with before/during section, offline demo in one command, CI |
| Nov 28-29 | Record video, submit by Nov 29 morning |

Should, only if all Must items work: Seeker app as a native APK, private invoice reading in a TEE, x402 paid check that earns.

## Open questions for Aleksandr

1. **Eligibility**: the site says it's "built for student teams". Are you a student (or teaming with one)?
2. **Name**: the NEAR rules said nothing may be confused with your older Solana app "Wardy". On Solana that app already exists. Same brand on purpose ("Wardy Agent", tied to Wardy), or a new name?
3. **Old code**: ask in the [Dev3pack Telegram](https://t.me/+k1f-taBk5JU5ODk0): "Can I reuse my own TypeScript policy engine from a NEAR project, if the README says what was built before vs during?"
4. **Repo**: new private GitHub repo `wardy-agent-solana`, made public before submitting?
