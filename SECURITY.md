# Security

Wardy Agent is a beta on Solana devnet with test money. It has **not been audited**. Please don't put real funds in a
vault yet.

## Reporting a problem

Please report privately through
[GitHub security advisories](https://github.com/Shur1ken4/wardy-agent-solana/security/advisories/new), not in a public
issue. Say what you found, how to reproduce it, and what it lets an attacker do. We'll answer within 3 days, fix
what's real, and credit you if you'd like.

In scope: the vault program (`programs/wardy_vault`), the API and public server (`apps/api`, `scripts/serve.ts`,
`scripts/hosted.ts`), the decision engine (`packages/core`) and the published packages (`@wardy-agent/*`).

Please don't test against other people's sandboxes on the public site, run load tests against it, or touch any
mainnet account. Each visitor gets their own sandbox with test money: attack your own.

## What protects what

| Layer | Holds the line on | How it's tested |
|---|---|---|
| The agent holds no key | The agent can only ask; Wardy Agent is the only spender | `NotGuard` tests in the program |
| The decision engine | Who is paid and why: lookalikes, new accounts, repeat bills, fake tokens, price jumps, manipulated text | Table tests in `packages/core/test`, the [Attack Lab](apps/attack-lab/results/latest.md), including a harder set written after the rules froze |
| The vault program | Caps, one payment per invoice, flagged payees, freeze, and after `lock_policy`, rules that only get stricter | LiteSVM tests, attack tests, a 3,000-step fuzz test against a model of the rules, and `npm run program:mutants`, which checks that the fuzz test catches 8 deliberately broken programs |
| The API | One owner's data and approvals stay theirs; one-time approval tokens that expire in 30 minutes; rate limits | `apps/api/test`, `scripts/test/hosted.test.ts` (including one visitor attacking another's sandbox) |
| The public server | Holds no keys at all and refuses to start with one | `assertNoKeys` tests |

## What you still have to trust

- **The guard key's holder runs the checks.** The vault limits what a dishonest or hacked guard could do (caps, no
  double payment, no flagged payee), but it can't force the guard to check.
- **The program's upgrade key**, held by the founder on devnet. Whoever holds it could replace the program. Before
  mainnet: an outside audit, then the key moves to a multisig, or the program is made immutable.
- **Before `lock_policy`, the owner key** can raise the caps, change the guard and withdraw. After it, a stolen owner
  key can only spend within the caps, like the guard, and withdraw only to the recovery wallet.
- **The detectors' judgement.** They're rules, and the Attack Lab shows what they still miss.
- **Solana and the SPL Token program.**

## Not yet done

- An outside audit.
- `lock_policy` on devnet: it's in the source, tests and the committed build
  ([`programs/wardy_vault/release`](programs/wardy_vault/release)). Since Dec 3, 2026 (epoch 1224) devnet refuses the
  old sBPF formats (SIMD-0500) but doesn't yet accept the new v3 one, so no program can be upgraded there for now. The
  devnet program is the Nov 29 build until then.
- A mainnet deployment.
