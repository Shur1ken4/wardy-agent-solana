# The rules

Every rule that pays, holds or refuses is open source. This page says where each one lives, so you can read the code
instead of trusting a summary.

## Where the numbers are

[`packages/core/src/config.ts`](../packages/core/src/config.ts) holds every threshold and every signal's score in one
table. For example: a total of 60 points or more is BLOCK, 30 or more is HOLD (`blockScore`, `holdScore`). Some signals
force a BLOCK or a HOLD on their own, whatever the total.

[`packages/core/src/decision.ts`](../packages/core/src/decision.ts) turns the signals into ALLOW, HOLD or BLOCK, a 0-100
risk score and the top reasons. The AI can only add signals; it can't remove one or lower a score.

## The checks

| Check | What it catches | Code |
|---|---|---|
| Lookalike payee | An address that starts and ends like one you've paid, but isn't it (address poisoning) | [`detectors/lookalike.ts`](../packages/core/src/detectors/lookalike.ts) |
| New account | A payee with hours of history and almost no activity | [`detectors/newAccount.ts`](../packages/core/src/detectors/newAccount.ts) |
| Repeat bill | The same bill again, often after a fake "payment failed, pay again" | [`detectors/duplicate.ts`](../packages/core/src/detectors/duplicate.ts) |
| Manipulated text | An invoice or email that tells the agent to skip checks or pay a "new" account | [`detectors/contextTamper.ts`](../packages/core/src/detectors/contextTamper.ts) |
| Wrong chain | An address that can't exist on the chain it's being paid on | [`detectors/crossChain.ts`](../packages/core/src/detectors/crossChain.ts) |
| Unusual amount | A price jump compared with what you really paid this payee before | [`detectors/unusualAmount.ts`](../packages/core/src/detectors/unusualAmount.ts) |
| Fake token | A token called USDC that isn't the real USDC mint | [`detectors/token.ts`](../packages/core/src/detectors/token.ts) |
| Owner's policy | Per-payment cap, daily budget, approval threshold | [`policy.ts`](../packages/core/src/policy.ts) |
| Wardy Network | A payee another owner's vault already reported, with signed evidence | [`network/`](../packages/core/src/network) |

## On Solana

The vault program enforces its own copy of the limits, so a bug or a stolen key in the server can't get around them:
only Wardy Agent's guard key can pay, never over the owner's caps, never twice for one invoice, never to a payee the
guard flagged. Source: [`programs/wardy_vault/src/lib.rs`](../programs/wardy_vault/src/lib.rs). Its errors, such as
`OverPerPaymentCap` and `PayeeFlagged`, show up in Solana Explorer when it refuses a payment.

`lock_policy` makes this one-way: after it the caps can only go down, the guard can't change, the owner's own payments
obey the caps, and withdrawals go only to the recovery wallet named at lock time. See [SECURITY.md](../SECURITY.md).

## Tested

The rules are tested as tables in `packages/core/test`, and the Attack Lab (`npm run demo -- --offline`) replays the
attack scenarios against them, including a holdout set that shows what they still miss. The program is also fuzzed: 3,000 random actions, each
answer checked against a model of these rules (`packages/providers/test/vaultFuzz.test.ts`).
