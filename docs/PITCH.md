# Wardy Agent: the pitch

## One line

**Stablecoins have no chargebacks. Wardy Agent checks every bill before your AI agent pays it.**

## The problem

AI agents now pay for things themselves: APIs, data, compute, in USDC on Solana, over x402. The Solana Foundation's
own Pay.sh (with Google Cloud) makes this one line of code. But **whoever sends the bill decides what the agent pays**:
the amount, the address and the token all come from the seller, and an agent obeys. A poisoned address, a fake USDC,
a 95-dollar "price update" or a "payment failed, pay again" all fit under a spending limit. Crypto can't be reversed.

## What Wardy Agent does

1. **The agent can't pay by itself.** Its money sits in a vault program on Solana. The agent holds no key.
2. **Every bill is checked first:** is this the address you usually pay, a normal amount, the real USDC, not a repeat?
3. **Three answers.** Real: paid. Unusual: your phone buzzes, you decide. Fake: refused, nothing moves, and every
   other Wardy Agent user is protected from that payee.

Even with Wardy Agent's own key, the vault program refuses to pay twice, pay over your cap, or pay a flagged scammer.

## The 20-second story

> My agent buys market data for a cent a call. One day the bill says: same company, new address. It looks identical;
> only the middle characters differ. Without Wardy Agent, my agent pays the scammer. With it, it's blocked before a
> cent moves, and that address is refused for every other agent too.

## Why it's different

| | Spending limits (Coinbase, Crossmint, Turnkey, AgentSafe…) | Transaction checkers (solguard…) | Hosted risk engines (t54) | **Wardy Agent** |
|---|---|---|---|---|
| Agent can skip the check | no | yes | depends | **no: no key** |
| Knows who *you* really paid | no | no | not stated | **yes** |
| The chain refuses a double payment | no | no | no | **yes** |
| Rules you can read and test | yes | yes | no (hosted) | **yes** |
| Shared scam list the vault reads | no | no | no | **yes** |

## Why Solana

Agent payments are happening here (x402, Pay.sh). Wardy Agent's second lock is a Solana program: caps, one receipt per
invoice, flags and freeze are enforced on chain, so trust in our server is limited by design.

## Fits the Foundation's request

The Request for Startups (Nov 9, 2026) asks for "Security for the agentic age": continuous monitoring of suspicious
transactions, onchain firewalls with clear intervention rules, and incident response. Wardy Agent is that firewall for
agent payments, with an audit trail and a one-tap freeze.

## Proof, not claims

- 12 attacks, 0 lost, 5 of 5 honest payments passed (`npm run demo -- --offline`), plus a published holdout of misses
- Real devnet transactions: the vault refusing Wardy Agent's own key (`npm run loop:devnet`)
- Real x402 payments on devnet, five dishonest APIs stopped (`npm run x402:devnet`)

## Who pays first

Developers whose agents pay for APIs over x402 or Pay.sh. One line (`createWardyFetch`) protects an agent. Business
model to test: free tier, then a fee per protected agent or per checked payment; later, wallet and agent platforms
embedding it.

## Honest status

Beta. Devnet and test money only. Not audited: an outside audit comes before any real money.
