# The Dev3pack video

**Strictly under 3 minutes.** A video over 3:00 loses prize eligibility, so the script runs about 2:10 and leaves
margin. It shows the real product: the live site, Solana Explorer, the npm package and the Attack Lab. Built like a YC
pitch: what it is in the first 15 seconds, one problem, a demo, proof, one line to close.

## Before you record

1. Close other windows and turn on Do Not Disturb (so no notifications appear).
2. Chrome, one window about 1440 wide, these tabs in order:
   1. <https://wardy-agent-solana.fly.dev> (open it fresh, so you get a new sandbox)
   2. <https://explorer.solana.com/address/BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ?cluster=devnet> (the vault program)
   3. <https://www.npmjs.com/package/@wardy-agent/agent-kit>
3. Record with **Shift + Command + 5**, choose "Record Selected Portion" around the Chrome window, and pick your
   microphone under Options.
4. Read the script out loud twice before recording. Slow is fine: the words fit the time at a calm pace.

## The shots

| Time | Do | Say |
|---|---|---|
| 0:00 | Live site, top | "AI agents now pay on their own. And they can be tricked into paying a scammer. Crypto can't be refunded." |
| 0:10 | Point at the headline | "Wardy Agent is a payment firewall for AI agents on Solana. The agent has no key. Every payment is checked first." |
| 0:20 | Press **Play demo traffic**. Click the BLOCK row that says "starts and ends like" | "A supplier says: our wallet changed. The address looks the same. Wardy Agent shows the difference, and blocks it." |
| 0:45 | Close the panel. **Waiting for you** → **Review** → **Reject** | "Payment failed, pay again? It was already paid. Wardy Agent asks me. One tap: not paid twice." |
| 1:05 | Press **Freeze**. Open **Attack Lab**, press **Run Attack Lab** | "Under attack? One tap freezes everything." |
| 1:15 | Tab 2: Solana Explorer | "The vault is a Solana program. Even our own key can't pay twice, overspend, or pay a flagged payee." |
| 1:30 | Tab 3: npm | "For developers, it's one install: Solana Agent Kit, x402, and MCP." |
| 1:45 | Tab 1: Attack Lab results, scroll slowly | "Twelve real attacks. Without Wardy Agent, the agent loses money. With it: nothing lost, and honest payments still go through." |
| 2:00 | Live site, top | "Wardy Agent. Try to trick it: wardy-agent-solana dot fly dot dev." |

About 2:10 at a calm pace. If you run long, pause less, but keep the BLOCK and the Attack Lab.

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
