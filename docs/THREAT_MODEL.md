# Threat model

## What we protect

| Asset | Where it lives |
|---|---|
| The agent's money | A vault account owned by the program, one per owner, one mint |
| The guard key (the only key that can ask the vault to pay) | Wardy Agent's server, in the git-ignored `.data/` folder |
| The owner's wallet (caps, freeze, withdraw, paying a held payment) | The owner's own wallet; on devnet, the demo owner in `.data/devnet/setup.json` |
| The owner's payment history | Wardy Agent's ledger, never published |
| What the agent read (invoices, emails, tool results) | Only in memory while checking; never stored in reports, never in a prompt as instructions |
| The Wardy Network | Signed reports off chain, and on Solana a flag account per reporter and payee |

## Who attacks, and how

| Attacker | Attack | What stops it |
|---|---|---|
| A payee or API | Poisoned address, wrong token, inflated or repeated invoice, injected instructions | Detectors and rules (first lock); caps, receipt per invoice and flags in the program (second lock) |
| A compromised worker agent | Pays by itself | It holds no key. The program accepts payments only from the guard (`NotGuard`) |
| A thief with the guard key | Drains the vault, pays twice, pays a scammer | The program still enforces the caps, one payment per invoice, and the freeze. The guard's own flags don't stop a thief holding that key: it can withdraw them first, in public. The owner can freeze and withdraw at any time |
| A thief with the guard key | Pays many small amounts to a fresh address, under the caps, with no flag | **Not stopped by the program.** Bounded by the daily cap. Freeze stops it |
| Someone poisoning the Network | Opens a throwaway vault and flags an honest merchant | Each flag lives at an address derived from its reporter and the payee, and a vault reads only its own guard's flag, so a stranger's flag is never read, on chain or by the server. (Found in our own red-team pass, 2026-11-25: before this, any vault owner's flag blocked every vault.) |
| A scammer | Flags their own address and withdraws the flag at once, so the address can never be flagged again | Withdrawing closes the flag account, and flags are per reporter, so nobody can reserve another reporter's flag. (Found in the same pass.) |
| Someone forging a report | Fake evidence | Reports are ed25519-signed and verified; only trusted reporters count off chain |
| A curious public | Learns who you pay | Reports carry only the public part of a verdict: never the amount, invoice text or history |

## Out of scope

- The owner's own wallet being stolen.
- A malicious owner.
- Mainnet funds: this submission runs on devnet with test money.
- Token scanning beyond "is this the real USDC mint".
