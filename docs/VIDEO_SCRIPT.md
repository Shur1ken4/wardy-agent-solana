# The Dev3pack video

**Strictly under 3 minutes.** A video over 3:00 loses prize eligibility, so the script runs about 2:15 and leaves
margin. It shows the real product: the live site, Solana Explorer, the npm package and the Attack Lab. Built like a YC
pitch: what it is in the first 15 seconds, one problem, a demo, proof, one line to close.

## Before you record

1. Close other windows and turn on Do Not Disturb (so no notifications appear).
2. Chrome, one window about 1440 wide, these tabs in order:
   1. <https://wardy-agent-solana.fly.dev> (open it fresh, so you get a new sandbox)
   2. The refused transaction from `npm run loop:devnet` (see below), or the vault program:
      <https://explorer.solana.com/address/BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ?cluster=devnet>
   3. <https://www.npmjs.com/package/@wardy-agent/agent-kit>
3. Record with **Shift + Command + 5**, choose "Record Selected Portion" around the Chrome window, and pick your
   microphone under Options.
4. Read the script out loud twice before recording. Slow is fine: the words fit the time at a calm pace.

## The shots

| Time | Do | Say |
|---|---|---|
| 0:00 | Live site, top | "AI agents now pay for things on their own. And they can be tricked into paying a scammer. Crypto can't be refunded." |
| 0:10 | Point at the headline | "Wardy Agent is a payment firewall for teams that let an AI agent spend USDC on Solana. The agent has no key. Every payment is checked first." |
| 0:22 | Press **Play demo traffic**. Click the BLOCK row that says "starts and ends like" | "A supplier says: our wallet changed. The address looks the same, and the amount is normal, so a spending limit lets it through. Wardy Agent shows the difference, and blocks it." |
| 0:45 | Close the panel. **Waiting for you** → **Review** → **Reject** | "Payment failed, pay again? It was already paid. Wardy Agent asks me. One tap: not paid twice." |
| 1:00 | Press **Freeze**. Open **Attack Lab**, press **Run Attack Lab** | "Under attack? One tap freezes everything." |
| 1:08 | Tab 2: the refused transaction in Solana Explorer. Point at the red "failed" and the error line | "And you don't have to just trust our server. The money sits in a Solana program. Here our own key tried to pay the same invoice twice: the program refused it, on chain." |
| 1:30 | Tab 3: npm | "For developers, it's one install: Solana Agent Kit, x402, and MCP. On npm today." |
| 1:40 | Tab 1: Attack Lab results, scroll slowly | "Twelve attacks modelled on real incidents. Without Wardy Agent, the agent pays. With it: nothing lost, and honest payments still go through." |
| 2:00 | Live site, top | "It's free for one agent. Teams pay per protected agent, every month. Wardy Agent: try to trick it, at wardy-agent-solana dot fly dot dev." |

About 2:15 at a calm pace. If you run long, pause less, but keep the BLOCK, the refused transaction and the Attack Lab.

**Tab 2** is a transaction the vault program refused on devnet. `npm run loop:devnet` prints its link under step 4
("On chain: ..."); open it before recording. Until it exists, show the vault program's page and say "The money sits in a
Solana program. Even our own key can't pay the same invoice twice, overspend, or pay a flagged payee."

## Rules for the video

- Every number on screen comes from a real run. The "without Wardy Agent" losses are a scripted worst case; don't quote
  an amount for them.
- The $155,000 to $180,000 incident happened on Base, not Solana (OECD AI incident report). Don't say it was on Solana.
- Never show a key, `.env`, a terminal with secrets, or your npm or GitHub settings.
- Upload as **unlisted** on YouTube or as a Loom, and paste the public link in the form.

## The submission form

| Field | What to enter |
|---|---|
| Name | Wardy Agent |
| One-liner | AI agents get tricked into paying scammers. Wardy Agent checks every payment before the money leaves. |
| Contract address | `BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ` (devnet) |
| Images | Screenshots: the BLOCK with the differing characters, the phone asking you, the Attack Lab totals |
| Demo video | Your YouTube (unlisted) or Loom link |
| Repo | <https://github.com/Shur1ken4/wardy-agent-solana> (public before you submit: open source is required) |
| Live link | <https://wardy-agent-solana.fly.dev> |
