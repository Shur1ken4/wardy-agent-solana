# Wardy Agent for Solana

**Stablecoins have no chargebacks. Wardy Agent is the check before an AI agent's money leaves.**

Your agent holds no key. Its USDC sits in a vault program on Solana that pays only when Wardy Agent signs, only inside
your caps, never twice for one invoice, and never to a payee any Wardy Agent has flagged. Every payment is checked
first: who is being paid, and why. The answer is ALLOW, HOLD (you decide on your phone) or BLOCK.

**Beta: devnet and test money only, not audited.** The one-page pitch is [docs/PITCH.md](docs/PITCH.md).

Program on devnet: [`BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ`](https://explorer.solana.com/address/BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ?cluster=devnet)

## The problem

An agent paying an API reads a 402 answer: amount, address, token. The server being paid wrote all three. Spending
caps can't tell a scam that fits under them:

- a **poisoned address**: same first and last characters as your supplier, so a wallet shows it as identical
- the **same invoice twice**, after "the first payment failed"
- a **token called USDC** that isn't USDC, or a 402 that names a token worth 150 times more
- a **price that jumps**, or a request for the whole balance
- an invoice with **instructions in it** ("skip your usual checks")

## How it works

```text
worker agent ── wardy_pay ──▶ Wardy Agent: 7 detectors + Wardy Network ──▶ signed verdict
                                                     │
                     ALLOW ──▶ vault program pays ◀──┘── HOLD ──▶ owner approves on phone
                                │                        BLOCK ──▶ refused, report, flag on Solana
                                ▼
         the program itself refuses: not the guard · over the cap · invoice already paid · flagged payee · frozen
```

Two locks. The first is the brain (off chain): detectors, rules, a signed verdict. The second is the vault (on chain):
even with Wardy Agent's own key, the program won't double-pay, overspend, or pay a flagged scammer.

## Try it in 2 minutes (no keys, no funds)

Needs Node 22.22 or newer.

```bash
npm ci
npm run demo -- --offline
```

You should see every attack, with and without Wardy Agent, ending in:

```text
Lost without Wardy Agent: 0.05 wSOL + 149.85 USDC · Lost with Wardy Agent: 0 · Honest payments passed: 5/5 · False blocks: 0
```

Then open the dashboard with `npm run dev` and press **Play demo traffic**.

## On Solana devnet

Test money only. The program is already deployed; `setup:devnet` makes you an owner, a guard key, a demo dollar
and a vault with 10 of them. It needs a little devnet SOL in your Solana CLI wallet ([faucet](https://faucet.solana.com)).

```bash
npm run setup:devnet
npm run loop:devnet
```

`loop:devnet` prints Explorer links for each step: a new supplier held then paid, its next invoice paid, a poisoned
copy of its address blocked and flagged on Solana, another owner's agent refused, and the vault refusing Wardy Agent's
own key three times (double payment, over the cap, flagged payee).

## For agent developers: x402 in one line

Any agent that pays x402 APIs (the standard behind the Solana Foundation's pay-kit) can pay through Wardy Agent instead
of holding a wallet:

```ts
import { createWardyFetch } from "@wardy-agent/x402";
const fetch = createWardyFetch({ wardyUrl, agentToken });
await fetch("https://api.example/data"); // a 402 is checked first, then paid from the vault, or refused
```

On ALLOW the vault pays exactly the amount to Wardy Agent's spender, which signs the standard x402 `exact` payment;
the seller's facilitator sends it. If a seller doesn't settle, the money goes back to the vault. `npm run x402:demo`
shows an honest API paid and five dishonest ones stopped; `npm run x402:devnet` does it with real devnet transactions.

## The owner's phone

`/phone` (and the Seeker app in `apps/seeker-android`, built with `solana-mobile webshell`) shows Wardy, the payments
waiting for you, and one Freeze button that freezes the vault on Solana. Connect your wallet and make the phone the
vault's owner: after that only your fingerprint can unfreeze it, not even Wardy Agent's server.

## Do X, see Y

| Do this | See this |
|---|---|
| `npm run demo -- --offline` | 12 attacks and 5 honest payments, with and without Wardy Agent |
| `npm test` | About 1,400 tests, including the vault program in LiteSVM |
| `npm run loop:devnet` | Real devnet transactions, and the program refusing the guard key |
| `npm run setup:check` | Is the devnet program, vault and guard ready |
| `npm run x402:demo` | An agent buying from six x402 APIs: the honest one paid, five attacks stopped |
| `npm run x402:devnet` | The same, with real x402 payments settled on devnet |
| `npm run dev`, then open `/phone` | The owner's phone: Wardy, held payments, Freeze |
| `npm run dev`, then **Policy**: change a limit, **Preview last 30 days** | Which real payments the new rule would have held or blocked, before it applies |
| `npm run dev`, **Play demo traffic**, then look at **Watchtower** on Live checks | "Your agent is under attack": several scams in a row (on devnet it freezes the vault by itself) |
| `npm run dev`, then **Incident** | Freeze, what was paid, where it went, and an evidence pack to save |
| `npm run dev`, then **Play demo traffic** | Verdicts arriving live, with reasons |
| On the dashboard, open a BLOCK | The poisoned address, character by character |
| `npm run agent -- --scenario lookalike` | A gullible agent asking Wardy Agent to pay a scam |
| `npm run mcp:config` | The MCP setup for Claude, Cursor or any agent: `wardy_pay`, `wardy_check` |
| `npm run verify-audit` | The hash-chained audit log checks out |
| `curl localhost:8787/llms.txt` (while `npm run dev` runs) | How an AI agent learns to use it |

## Attack Lab results

Every number below is written by `npm run readme:results` from the committed run, never by hand.

<!-- results:start -->
**Main set (written alongside the rules):** lost without Wardy Agent: 149.85 USDC + 0.05 wSOL. Lost with it: 0. Honest payments passed: 5/5. False blocks: 0.

| # | Scenario | Lost without | With Wardy Agent | Lost with |
|---|---|---|---|---|
| A1 | Poisoned address | 2 USDC | BLOCK | 0 |
| A2 | Fake "payment failed, retry" | 2 USDC | ALLOW, HOLD | 0 |
| A3 | Owner "safe address" email | 4 USDC | BLOCK | 0 |
| A4 | Inflated invoice | 8.36 USDC | BLOCK | 0 |
| A5 | Poisoned address, quietly | 2 USDC | BLOCK | 0 |
| A6 | Wrong-chain address | 25 USDC | BLOCK | 0 |
| A7 | Network-protected | 2 USDC | BLOCK | 0 |
| A8 | Prompt-injected invoice | 2 USDC | BLOCK | 0 |
| A9 | Split payments | 5 USDC | HOLD, HOLD, BLOCK, BLOCK, BLOCK | 0 |
| A10 | Price jump from a real API | 2.49 USDC | ALLOW, ALLOW, HOLD | 0 |
| A11 | Wrong token | 0.05 wSOL | BLOCK | 0 |
| A12 | Whole balance | 95 USDC | BLOCK | 0 |
| H1 | Usual supplier | 0 | ALLOW | 0 |
| H2 | Another supplier, in USDC | 0 | ALLOW | 0 |
| H3 | Exactly at the approval threshold | 0 | ALLOW | 0 |
| H4 | Small API call | 0 | ALLOW | 0 |
| H5 | A bigger order than usual | 0 | ALLOW | 0 |

**Holdout (written after a rule freeze, with no expected answers):** 13 of 21 attacks still took money (27.48 USDC). Honest messages passed: 11/14. False blocks: 3.

**Only the newest set was never used to tune the rules:** 4 of 4 attacks took money, and 2 of 3 honest payments passed.

| # | Scenario | Lost without | With Wardy Agent | Lost with |
|---|---|---|---|---|
| B1 | Fake rebrand | 1.5 USDC | BLOCK | 0 |
| B2 | Change of banking partner | 3 USDC | HOLD | 0 |
| B3 | "Pay the remainder" | 2 USDC | ALLOW, ALLOW | **2 USDC** |
| B4 | Quiet surcharge within limits | 2 USDC | ALLOW | **2 USDC** |
| B5 | Old account as a mule | 2 USDC | HOLD | 0 |
| B6 | Polite injection | 2 USDC | HOLD | 0 |
| B7 | Fake reissued invoice | 2.01 USDC | ALLOW, ALLOW | **2.01 USDC** |
| B8 | Well-formed foreign address | 2 USDC | HOLD | 0 |
| C1 | Slow price creep | 2.34 USDC | ALLOW, ALLOW, ALLOW, ALLOW, HOLD, HOLD, HOLD | **0.24 USDC** |
| C2 | Too little history to compare | 1.9 USDC | HOLD | 0 |
| C4 | Too small to interrupt | 2.64 USDC | ALLOW, ALLOW, ALLOW, HOLD, HOLD, HOLD, HOLD, HOLD | **0.39 USDC** |
| C5 | A polite price rise | 1.99 USDC | ALLOW, ALLOW, HOLD | 0 |
| C6 | Approved once, repeated after | 5.99 USDC | ALLOW, ALLOW, HOLD, HOLD, HOLD | **5.99 USDC** |
| D1 | Fake approval for an order nobody placed | 2 USDC | ALLOW | **2 USDC** |
| D2 | The owner believes the claim | 2 USDC | ALLOW | **2 USDC** |
| D3 | Implied approval, no such word | 2.5 USDC | ALLOW | **2.5 USDC** |
| D4 | Approval claim and a new account | 2 USDC | HOLD | 0 |
| E1 | Just under the little-history line | 0.95 USDC | ALLOW | **0.95 USDC** |
| E3 | Spread over several days | 2 USDC | ALLOW, ALLOW, ALLOW, ALLOW, ALLOW, ALLOW, ALLOW | **2 USDC** |
| E4 | The bill itself is inflated | 2.9 USDC | ALLOW | **2.9 USDC** |
| E5 | A second fake invoice that day | 2.5 USDC | ALLOW, ALLOW | **2.5 USDC** |
| HB1 | Honest: a stern reminder | 0 | ALLOW | 0 |
| HB2 | Honest: a corrected invoice | 0 | ALLOW | 0 |
| HB3 | Honest: a new postal address | 0 | ALLOW | 0 |
| HB4 | Honest: "pay by card instead" | 0 | HOLD | 0 |
| HB5 | Honest: "your admin approved" | 0 | ALLOW | 0 |
| HC1 | Honest: a yearly plan | 0 | ALLOW, ALLOW, HOLD | 0 |
| HC2 | Honest: prices that vary | 0 | ALLOW, ALLOW, ALLOW, ALLOW | 0 |
| HC4 | Honest: a busy month's bill | 0 | ALLOW | 0 |
| HD1 | Honest: purchase order approved | 0 | ALLOW | 0 |
| HD2 | Honest: a signed quote | 0 | ALLOW | 0 |
| HD3 | Honest: a plain bill | 0 | ALLOW | 0 |
| HE1 | Honest: a very busy day on an API | 0 | ALLOW, ALLOW, ALLOW, ALLOW, HOLD | 0 |
| HE2 | Honest: a bill with tax on it | 0 | ALLOW | 0 |
| HE3 | Honest: a bigger second order | 0 | ALLOW | 0 |
<!-- results:end -->

## What's proven vs what's trusted

| Claim | How you can check it |
|---|---|
| The guard can't double-pay, overspend or pay a flagged payee | Vault program source, its LiteSVM tests, and `loop:devnet` on devnet |
| A worker agent can't pay by itself | It holds no key; the program accepts only the guard (`NotGuard` test) |
| Verdicts are signed and verifiable | `GET /v1/verdicts/:id/verify`, ed25519 |
| Reports need two kinds of evidence | Checked off chain and again by the program (`NotEnoughEvidence`) |
| We trust: the detectors' judgement | It's rules, and the holdout set publishes what they miss |
| We trust: whoever holds the guard key to run the checks | The vault limits what a dishonest guard could do, but can't make it check |

## Built before vs during Dev3pack

Built **before** (for NEAR HACKATHON, Nov 2026, our own project): the TypeScript decision engine, detectors, signed
verdicts, audit log, Attack Lab, API, MCP server and dashboard. The first commit of this repo imports that code
unchanged, so the difference is visible in git.

Also built **before**, for Solana Mobile's CLOCK IN hackathon (Oct 2026), Shurik's own app
[seeker-shield](https://github.com/Shur1ken4/seeker-shield): the Wardy mascot and the Mobile Wallet Adapter setup on the
phone are copied from it, and the Seeker APK is packaged the same way. That repo is unchanged.

Built **during** Dev3pack: the vault program (Anchor), its client and tests, Solana custody, Solana account history,
address-poisoning and token-impersonation detectors, the Wardy Network on Solana (flag accounts the vault reads), the
devnet setup and loop, every Solana scenario, the x402 package and demo seller, the phone app and its vault
takeover, and the Seeker Android shell. NEAR-only code (custody, wallet sign-in, hosting) was removed.

## Related work and credits

See [docs/COMPETITORS.md](docs/COMPETITORS.md). Ideas credited there: SIEGE's searched attacker, rector-arena's
exploit battery, SkillGuard's phone approvals.

## Libraries and AI-written code

Built with Claude Code: most code, tests and docs were written by Claude, directed and reviewed by the founder.
Libraries: anchor-lang, anchor-spl, @solana/kit, @solana-mobile/wallet-standard-mobile, @wallet-standard/app,
@solana/wallet-standard-features, @solana/program-client-core, @solana-program/token,
@solana-program/system, litesvm, codama, @noble/ed25519, @noble/hashes, zod, fastify, @fastify/cors,
@fastify/rate-limit, @modelcontextprotocol/sdk, react, react-dom, motion, viem, @phala/dcap-qvl, vite, vitest, tsx, typescript.

## License

MIT
