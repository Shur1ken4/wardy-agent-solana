# What to build next, as a judge and as a founder

## What a Dev3pack judge looks for

From the [FAQ](https://hack.dev3pack.xyz/faq), checked 2026-11-19: a demo under 3 minutes that shows the product
working, a deployed program, a clean repo, real-world impact, and **depth of Solana and its SDKs**. Stage 2 reads the
code and checks the live demo. Partners named so far: Solana Mobile, ElevenLabs, Firecrawl, Supabase.

So a judge wants to see, in this order:

1. **An attack fail on screen**, with the transaction on Solana Explorer to prove nothing moved.
2. **Solana doing the enforcing**, not a server: the program refusing the double payment, the over-cap payment and the
   flagged payee, even for Wardy Agent's own key. (Done: `npm run loop:devnet`.)
3. **A phone**: the owner approves or freezes from a Seeker.
4. **One command** that works from a clean clone. (Done: `npm run demo -- --offline`.)

## The founder's case

**Pain:** stablecoin payments have no chargebacks. The Solana Foundation's own
[pay-kit](https://github.com/solana-foundation/pay-kit) makes "an agent pays any API" one line of code. The amount,
the address and the token in a 402 answer are all written by the server being paid. An agent obeys them.

**Who pays first:** developers who give an agent a USDC balance and let it buy API calls, data and compute. One
mistake costs them the whole balance. Wardy Agent is a wrapper around the pay call, plus a vault.

**Why it's 10x, not 10%:** every Solana competitor does one half. Wardy Agent knows who you've really paid, and the
chain refuses to pay without its verdict. A stolen guard key still can't double-pay, overspend or pay a flagged payee.

## Proposed features, ranked

| # | Feature | Why it wins | Cost | Status |
|---|---|---|---|---|
| 1 | **Seeker app**: HOLD inbox, one-tap approve, big Freeze button that signs on chain | Seeker prize, and the most memorable 10 seconds of the video | 2 days | Next |
| 2 | **pay-kit / x402 wrapper**: `wardyFetch(url)` reads the 402, asks Wardy Agent, pays from the vault | Speaks the Solana Foundation's own payment standard; a one-line install for any agent | 1 day | Next |
| 3 | **"Rob the agent" page**: a public devnet vault anyone can attack with a crafted 402; a live wall of attempts | Entertaining, and proof in public. Our old "Trick the shield" idea, on Solana | 1 day | Next |
| 4 | **Raw transaction check**: `wardy_check` on a base64 transaction an agent is handed: hidden `Approve`, `SetAuthority`, `CloseAccount`, unknown programs | Closes the gap with the pre-sign checkers | 1 day | Should |
| 5 | **Voice alert** (ElevenLabs): the phone says "Wardy blocked a poisoned address" | A partner track if one is added; good in a video | Half a day | If time |
| 6 | **Firecrawl attack**: the agent scrapes a page with hidden instructions, and Wardy Agent catches the payment it leads to | Shows prompt injection end to end, with a partner tool | Half a day | If time |
| 7 | Anchor the audit chain and the report feed's Merkle root on Solana | Same as NEAR, cheap with the program already deployed (`init_root`, `update_root` exist) | Half a day | Should |
| 8 | Searched worst case (credit SIEGE) | Honest red-teaming beyond fixed sets | 2 days | After the hackathon |

## What we deliberately leave out

A token, an NFT, votes or reputation by popularity, a custom wallet, and mainnet funds. Same as NEAR.
