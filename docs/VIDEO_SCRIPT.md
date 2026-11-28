# The Dev3pack video

**Strictly under 3 minutes.** A video over 3:00 loses prize eligibility, so the script runs 2:40 and leaves 20 seconds of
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

| Time | Screen | Do | Say |
|---|---|---|---|
| 0:00–0:15 | Live site, top of the page | Nothing yet | "AI agents now pay for things on their own. And they can be tricked into paying a scammer: in May, one hidden instruction made an agent's wallet send away about a hundred and sixty thousand dollars. Crypto can't be refunded." |
| 0:15–0:28 | Same | Point at the headline | "Wardy Agent is a payment firewall for AI agents on Solana. The agent holds no key. Every payment is checked before money leaves a vault the agent can't touch." |
| 0:28–0:55 | Live checks | Press **Play demo traffic**. Wait for the first ALLOW, then the BLOCK. Click the BLOCK row whose reason says "starts and ends like" | "Here's an agent paying bills. An honest bill from a supplier I've paid before: paid. Then the same company says 'our wallet changed'. The address looks identical, but Wardy Agent lights up the characters that differ, and blocks it. Nothing paid." |
| 0:55–1:15 | **Waiting for you** | Close the panel. Under **Waiting for you**, press **Review**, then **Reject** | "This one says 'payment failed, please pay again'. It didn't fail: the same bill was paid seconds ago. So Wardy Agent asks me first. One tap, and nothing is paid twice." |
| 1:15–1:30 | Top bar | Press **Freeze**: the orange bar says nothing can be paid. Then open **Attack Lab** and press **Run Attack Lab** (it needs about 20 seconds, so it runs while you show the next two tabs) | "If my agent is under attack, the watchtower alerts me within seconds, and one tap freezes everything." |
| 1:30–1:50 | Tab 2: Solana Explorer, the vault program | Scroll the program's transactions slowly | "And this isn't just a rule on a server. The vault is a Solana program. Even our own key can't pay the same invoice twice, can't go over the owner's cap, and can't pay a payee we flagged." |
| 1:50–2:10 | Tab 3: the npm page | Point at `npm install @wardy-agent/agent-kit` | "For developers, it's one line. A plugin for Solana Agent Kit, a safe fetch for x402 and pay.sh, and an MCP server for Claude and Cursor. They're on npm today." |
| 2:10–2:30 | Back to tab 1: **Attack Lab** | The run has finished. Scroll slowly through the table: every row says 0 lost with Wardy Agent | "We replay twelve real attack patterns against the same agent, with and without Wardy Agent. Without it, the agent loses money. With it: nothing lost, and every honest payment still goes through." |
| 2:30–2:40 | Live site, top | Nothing | "Wardy Agent. AI agents get tricked into paying scammers; we check every payment before the money leaves. Try to trick it yourself: wardy-agent-solana dot fly dot dev." |

Stop recording at 2:40 or earlier. If you run long, cut words, never the BLOCK or the Attack Lab.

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
