# Who else does this, on Solana and NEAR

Checked 2026-11-19, 2026-11-20 and 2026-11-23, from public READMEs and vendor pages. We haven't run their code. A blank means we
didn't find the feature, not that it can't exist.

## The short version

Everyone in this space answers **"how much may this agent spend?"** or **"what does this transaction do?"**.
Wardy Agent answers **"who is being paid, and why, and is it a scam?"**, and makes the chain refuse to pay without
that answer.

## Solana

| Project | What it does | What it misses |
|---|---|---|
| [AgentGuard Protocol](https://github.com/davidweb3-ctrl/agentguard-protocol) | Policy vault: merchant allowlist, token limits, pause via a Solana Action, x402 demo | Only limits. An allowlist blocks every honest new supplier |
| [AgentSafe](https://github.com/0xNaezo/AgentSafe) | On-chain vault with daily, hourly and per-payment caps; Blink approval over the limit | Only caps. A lookalike or a repeat invoice under the cap is paid |
| [SolAgent Vault](https://github.com/HkSolDev/solagent-vault) | PDA vault, allowlist, per-call cap, per-minute rate limit, panic lock | Same: how much, not who |
| [SkillGuard](https://github.com/VincenzoImp/skillguard) | Agent proposes an action manifest, policy filters it, owner approves on an Android app, receipt on chain | The strongest phone story. Doesn't judge the payee or the invoice |
| [solana-agent-firewall](https://github.com/winsznx/solana-agent-firewall) | Pre-sign checker for a serialized transaction, as an MCP tool | Advice only: the agent still holds a key and can ignore it |
| [solguard](https://github.com/mirahahmed3690/solguard) | Declarative ALLOW/DENY per instruction, recipient allowlists | Advice only, and no memory of who you've paid |
| [solana-tx-firewall](https://github.com/Ath404/solana-tx-firewall) | Rust rules screen a transaction or a Blink for unlimited approvals and authority changes | Strong on drainer transactions. Not about payees or invoices |
| [SolShield](https://github.com/Blanksite/solshield-protocol) | Transaction decompiler, Blink inspector, policy vault, private AI | Wallet drainers, not agent payments |
| [GuardX402](https://github.com/luacantu/guardx402) | Budget and audit log in front of every x402 payment | Budgets only |
| [Solana Agent Security skill](https://github.com/Gentech-Labs/solana-agent-security) | Token safety, drain patterns, approval monitoring, as an AI skill | Advisory checklist |
| Wallet platforms: [Squads](https://squads.so/blog/introducing-the-squads-policy-network-(spn)), [Swig](https://solanacompass.com/learn/breakpoint-25/swig-the-future-of-smart-wallets-on-solana), Crossmint, Coinbase AgentKit, Virtuals | Spending limits, roles, session keys, kill switches at the signing layer | "How much". Good places for Wardy Agent to plug in later |

## Funded companies (added 2026-11-23)

| Company | What it does | How Wardy Agent differs |
|---|---|---|
| [t54 Labs](https://www.theblock.co/news/deals/2026-02-25-ripple-franklin-templeton-ai-agent-trust-startup-t54-labs-391273) ($5M seed, Ripple, Franklin Templeton; live on Solana, Base, XRP Ledger) | Identity, limits and live risk checks on agent payments, with an audit record. Its open-source [x402-secure](https://github.com/t54-labs/x402-secure) is a facilitator proxy that collects the agent's reasoning trace and sends it to t54's hosted risk engine, Trustline, for liability and disputes | Closest competitor. Their checks run in a hosted engine we can't read, and they sit on the facilitator side. Ours are open rules anyone can read and test, the agent holds no key at all, and the chain itself refuses a double payment, an over-cap payment and a flagged payee. We also know who *this owner* has really paid, which catches poisoned addresses |
| Wallet platforms: Coinbase AgentKit, Crossmint, Privy, Turnkey, Cobo, Circle | Spending limits enforced by the wallet's contract or signing enclave | "How much", not "who and why". A good place to plug Wardy Agent in later |
| Nava, AIR | Reported large seed rounds for agent security (from a research summary; not checked here) | TODO-VERIFY before naming them in a pitch |

**The ecosystem's own direction:** the Solana Foundation and Google Cloud launched [Pay.sh](https://solana.com/news/solana-foundation-launches-pay-sh-in-collaboration-with-google-cloud) on May 5, 2026: agents pay for Google Cloud and community APIs per request in USDC, over x402. Every one of those 402 answers is a bill written by the seller, which is exactly what Wardy Agent checks. The Foundation's [Request for Startups](https://solanacompass.com/news/solanas-new-request-for-startups-lists-11-ideas-from-housing-futures-to-ai-wallet-advisors) (Nov 9, 2026) lists "Security for the agentic age": continuous monitoring of suspicious transactions, onchain firewalls, and fund tracing.

## NEAR (the hackathon we came from)

The NEAR field converged on the security track's starter prompt: a policy wallet, a blocklist, a counterparty score and
an approval step ([Leash](https://github.com/halfabillion/near-leash), [Halter](https://github.com/Arashrahmaniii/halter),
[NearGuard](https://github.com/georgeonweb3/near-guard), [Sentinel](https://github.com/NathanOyewole/sentinel),
[Checkpoint](https://github.com/Phantomcall/Checkpoint__V2)). The ones with ideas worth crediting:

| Project | The idea | What we take from it |
|---|---|---|
| [SIEGE](https://github.com/StarAtNyte/siege) | An evolutionary attacker that searches for the guard's worst loss | Planned: a searched worst case on top of our fixed and holdout sets |
| [Probarion](https://github.com/probarion/probarion) | Owner-signed mandates, hash-chained ledger anchored on chain | We already chain the audit log; anchoring it on Solana is cheap |
| [rector-arena](https://github.com/RECTOR-LABS/rector-arena) | "Damn Vulnerable Agent Wallets": an exploit battery against policy engines | We check its race and freeze cases against our vault (see below) |
| [Tapproved](https://github.com/manex-tech/tapproved) | Big payments wait for a physical button | Same instinct as our phone approval |

## What only Wardy Agent combines

| | Caps vaults | Pre-sign checkers | **Wardy Agent** |
|---|---|---|---|
| The agent can't skip the check | yes | **no** | yes |
| Catches a poisoned copy of an address you paid | no | no | **yes** |
| The same invoice paid twice | paid | paid | **refused by the chain** |
| A token called USDC that isn't USDC | partly | yes | yes |
| A drain request | yes (cap) | yes | yes (cap, on chain) |
| A shared list of bad payees, with evidence, that the vault itself reads | no | no | **yes** |
| A hacked guard still can't double-pay, overspend or pay a flagged payee | n/a | n/a | **yes, proven on devnet** |
| Publishes its own misses and false blocks | no | no | **yes** |

### rector-arena's cases, against our vault

- **Caps race** (many spends at once settle past a best-effort cap): the cap lives in the vault account, and Solana
  runs writes to one account in order, so each payment sees the last one's total. Not possible here.
- **Freezes leak** (an order made before a freeze settles after it): there are no resting orders. A payment is one
  transaction, and it checks `frozen` when it runs.
- **Ambiguous status** (a retry double-spends): the receipt account per invoice makes a second payment fail on chain,
  and our client never calls an unconfirmed payment "failed".

## Where others are ahead

| Gap | Who has it | Plan |
|---|---|---|
| A real phone app | SkillGuard (Android APK) | Seeker app for approvals and freeze: see [FEATURES.md](FEATURES.md) |
| Decoding any transaction an agent is handed | solana-tx-firewall, SolShield | `wardy_check` on a raw transaction: see [FEATURES.md](FEATURES.md) |
| Token scanning | Blockaid, Gentech | Not our job: we check payments |
