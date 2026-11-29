# The Dev3pack video

**Strictly under 3 minutes.** A video over 3:00 loses prize eligibility, so the script runs about 2:35 and leaves
margin. It shows the real product: the live site, Solana Explorer, the npm package and the Attack Lab. Built like a YC
pitch: what it is in the first 15 seconds, one problem, a demo, proof, one line to close.

## Before you record

1. Close other windows and turn on Do Not Disturb (so no notifications appear).
2. Chrome, one window about 1440 wide, these tabs in order:
   1. <https://wardy-agent-solana.fly.dev> (open it fresh, so you get a new sandbox)
   2. The refused transaction (link below, under the shots)
   3. <https://www.npmjs.com/package/@wardy-agent/agent-kit>
3. Record with **Shift + Command + 5**, choose "Record Selected Portion" around the Chrome window, and pick your
   microphone under Options.
4. Read the script out loud twice before recording. Slow is fine: the words fit the time at a calm pace.

## The shots

| Time | Do | Say |
|---|---|---|
| 0:00 | Live site, top | "AI agents now have wallets. Scammers noticed. Solana and Google Cloud just launched Pay.sh, so agents can buy services on their own. Last year, scammers took at least fourteen billion dollars in crypto, and scams where someone pretends to be someone else grew more than ten times. This year, one hidden message made an AI agent send away about a hundred and sixty thousand dollars. An agent can't tell a fake bill from a real one. And crypto has no refund." |
| 0:30 | You, on camera | "I'm Shurik. A year ago I worked on Safeguard, a more secure crypto wallet with multisig. This year I built a Solana wallet app for the Seeker phone." |
| 0:40 | Point at the headline | "Now I built Wardy Agent: your AI agent's bodyguard. It stands between your agent and your wallet. The agent has no key. Every time it wants to pay, it has to ask Wardy Agent, and Wardy Agent checks the bill first. Like a bank's fraud check, for AI agents on Solana." |
| 0:48 | Press **Play demo traffic**. Click the BLOCK row that says "starts and ends like" | "Here a scammer sends a bill: 'we changed our address'. It looks the same at the start and the end. But the middle is different. Wardy Agent spots it, and says no." |
| 1:08 | Close the panel. **Waiting for you** → **Review** → **Reject** | "This bill says: 'payment failed, pay again'. But we already paid it. So Wardy Agent asks me first. One tap: not paid twice." |
| 1:23 | Press **Freeze**. Open **Attack Lab**, press **Run Attack Lab** | "If something looks wrong, one tap stops all payments." |
| 1:30 | Tab 2: the refused transaction in Solana Explorer. Point at "Error", then scroll to the log line "This payee is flagged in the Wardy Network" | "And you don't have to just trust us. The money is locked on Solana. Here our own key tried to pay that same scammer anyway. Solana itself said no: this payee is flagged. Anyone can check." |
| 1:50 | Tab 3: npm | "For developers, adding it takes one line. It works with Solana Agent Kit, Pay.sh, and Claude." |
| 2:00 | Tab 1: Attack Lab results, scroll slowly | "We tried twelve tricks that really happen. Without Wardy Agent, the agent got fooled and paid. With it, nothing was lost, and honest bills still got paid." |
| 2:20 | Live site, top | "Wardy Agent: a bodyguard between your AI agent and your wallet. Free for one agent, teams pay monthly. Try to trick it yourself: wardy-agent-solana dot fly dot dev." |

About 2:35 at a calm pace. If you run long, pause less, but keep the BLOCK, the refused transaction and the Attack Lab.

**Tab 2** is a real transaction the vault program refused on devnet (Nov 29, 2026): Wardy Agent's own key tried to pay
a flagged scammer, skipping every check, and the program said no. Nothing moved.
<https://explorer.solana.com/tx/3NxWVnvr91BiWp7ZSEHRZWqUXvJJoJPqp3hXxeZrZG64pSi8UJNfCnzyzgEmTBftLkywLSZRRueNZg26DdoWS2e7?cluster=devnet>
The log line near the bottom reads "Error Message: This payee is flagged in the Wardy Network." `npm run loop:devnet`
makes new ones any time (steps 4 to 6 print "On chain: ..."); step 5 is the same for an amount over the owner's cap.

## Rules for the video

- Every number on screen comes from a real run. The "without Wardy Agent" losses are a scripted worst case; don't quote
  an amount for them.
- The $155,000 to $180,000 incident happened on Base, not Solana (OECD AI incident report). Don't say it was on Solana.
- The opening numbers: Chainalysis's 2026 Crypto Crime report says scams took in at least $14 billion on chain in 2025
  (it may reach $17 billion), and impersonation scams rose about 1,400% from 2024. Pay.sh launched on May 5, 2026, from
  the Solana Foundation with Google Cloud. Say "at least fourteen billion" and "more than ten times", nothing bigger.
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
