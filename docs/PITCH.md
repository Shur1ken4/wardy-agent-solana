# Wardy Agent: the pitch

## One line

**AI agents get tricked into paying scammers. Crypto can't be refunded. Wardy Agent checks every payment before the
money leaves.**

## The problem

Agents now pay on their own: APIs, data, compute, in USDC on Solana, over x402 and pay.sh. The bill comes from the
seller, and the agent obeys it: the amount, the address, the token. A lookalike address, a fake USDC, "payment failed,
pay again" or "your owner approved this" all fit under a spending limit. In May 2026 a hidden instruction posted on X
got an AI agent's wallet to send tokens worth about $155,000 to $180,000 (on Base;
[OECD AI incident report](https://oecd.ai/en/incidents/2026-05-04-4a73)).

## What Wardy Agent does: one workflow

| Step | What happens |
|---|---|
| **Stop** | The agent holds no key. Its money sits in a vault program on Solana that pays only with Wardy Agent's verdict: ALLOW pays, HOLD asks the owner's phone, BLOCK refuses and flags the address for every vault Wardy Agent guards. Even Wardy Agent's own key can't pay twice, over the cap or to a flagged payee. |
| **Notice** | The watchtower alerts in seconds: a supplier being imitated, scams in a burst, money leaving the vault outside Wardy Agent. |
| **Contain** | One tap freezes the vault on Solana. |
| **Investigate** | Incident: what was paid, where it went, an evidence pack. |

## The 3-minute video, as one story

1. My agent buys market data from the same company every month. (Dashboard: a normal payment, paid.)
2. A bill arrives: same company, "our wallet changed". The address looks identical. (Without Wardy Agent: the money is
   gone.)
3. With Wardy Agent: BLOCK in under a second, the differing characters lit up, the address flagged on Solana.
4. The attacker tries again, and again. The watchtower: "Your agent is under attack". My phone buzzes; one tap freezes
   the vault on Solana.
5. The same check inside Solana Agent Kit and real pay.sh sellers: one line for any agent developer.

## Why it's different

| | Spending limits (Coinbase, Crossmint, Turnkey, pay.sh's own) | Transaction checkers | Hosted risk engines (t54) | **Wardy Agent** |
|---|---|---|---|---|
| Agent can skip the check | no | yes | depends | **no: no key** |
| Knows who *you* really paid | no | no | not stated | **yes** |
| The chain refuses a double payment | no | no | no | **yes** |
| Shared scam list the vault reads | no | no | no | **yes** |
| Alerts and freeze within seconds | no | no | not stated | **yes** |

## Why Solana

Agent payments are happening here (x402, pay.sh, Solana Agent Kit). The second lock is a Solana program: caps, one
receipt per invoice, flags and freeze are enforced on chain, so trust in our server is limited by design.

## Fits the Foundation's request

"Security for the agentic age" asks for one concrete defensive workflow, faster to detect, investigate or contain.
Ours: an agent being tricked into paying.

## Proof, not claims

- 12 attacks, 0 lost, 5 of 5 honest payments passed (`npm run demo -- --offline`), plus a published holdout of misses
- Real devnet transactions: the vault refusing Wardy Agent's own key (`npm run loop:devnet`)
- Solana Agent Kit and real pay.sh sellers (`npm run demo:agent-kit`, `npm run demo:pay-sh`)
- An alert 2.4 s after money left the vault outside Wardy Agent, on devnet

## Who pays first

Small teams whose agents spend USDC over x402 or pay.sh. One line protects an agent. To test: a free tier, then a fee
per protected agent; later, wallet and agent platforms embedding it.

## Honest status

Beta. Devnet and test money only. Not audited: an outside audit comes before any real money.
