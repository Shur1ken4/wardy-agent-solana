# Connect an agent over MCP

The MCP server gives an agent four tools and no keys: `wardy_pay` (the only way to send money), `wardy_check`,
`wardy_status` and `wardy_network_lookup`. Every payment goes through a Wardy Agent check first.

## Against the live sandbox (test money, nothing to install)

1. Get a sandbox credential:

   ```bash
   curl -s -X POST https://wardy-agent-solana.fly.dev/v1/sandbox
   ```

   It answers with an `agentToken` (for the agent) and an `ownerToken` (for you, the owner). Give the agent only the
   `agentToken`.

2. Add the server to Claude Code, Claude Desktop, Cursor or any MCP client:

   ```json
   {
     "mcpServers": {
       "wardy-agent": {
         "command": "npx",
         "args": ["-y", "@wardy-agent/mcp"],
         "env": {
           "WARDY_API_URL": "https://wardy-agent-solana.fly.dev",
           "WARDY_AGENT_TOKEN": "<agentToken>",
           "WARDY_OWNER_ID": "demo-owner"
         }
       }
     }
   }
   ```

3. Ask the agent: "Use wardy_pay to pay 2 USDC to EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju for invoice 77."
   You should see BLOCK: it's a lookalike of a supplier the demo owner pays.

Sandboxes are cleared after two idle hours.

## Against your own copy (offline)

```bash
npm ci
npm run dev
npm run mcp:config
```

`mcp:config` prints the exact command for Claude Code and the JSON for Claude Desktop, with this machine's paths and
the public offline credential (`offline-agent-token`, owner `demo-owner`). For devnet, replace `WARDY_AGENT_TOKEN` and
`WARDY_OWNER_ID` with the values in your `.env`. Always the agent token, never the owner's.
