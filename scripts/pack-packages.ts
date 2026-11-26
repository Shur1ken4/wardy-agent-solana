// `npm run pack:packages`: builds the three packages an agent developer installs into `publish/`, ready for
// `npm publish`. The workspace packages stay as they are (TypeScript source, for the repo's own tools); what goes to npm
// is plain JavaScript with type definitions, and only the files an agent needs.
//   publish/agent-kit  @wardy-agent/agent-kit  the Solana Agent Kit plugin
//   publish/x402       @wardy-agent/x402       a fetch that checks every x402 or pay.sh payment first
//   publish/mcp        @wardy-agent/mcp        the MCP server for Claude, Cursor and any MCP client
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "publish");
const VERSION = "0.1.0";
const LIVE = "https://wardy-agent-solana.fly.dev";
const versionOf = (name: string) => (JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")) as { packages: Record<string, { version?: string }> }).packages[`node_modules/${name}`]?.version;

interface Pack {
  dir: string;
  name: string;
  description: string;
  /** Source files to compile; their own relative imports come along. */
  entry: string[];
  main: string;
  bin?: string;
  dependencies: string[];
  keywords: string[];
  readme: string;
}

const PACKS: Pack[] = [
  {
    dir: "agent-kit",
    name: "@wardy-agent/agent-kit",
    description: "Solana Agent Kit plugin: the agent's only way to send money goes through a Wardy Agent check first.",
    entry: ["packages/agent-kit/src/index.ts"],
    main: "packages/agent-kit/src/index.js",
    dependencies: ["zod"],
    keywords: ["solana", "solana-agent-kit", "ai-agent", "payments", "security", "usdc"],
    readme: `# @wardy-agent/agent-kit

AI agents get tricked into paying scammers. This plugin gives a Solana Agent Kit agent one way to pay, \`WARDY_PAY\`, and
takes the kit's own \`TRANSFER\` away, so the model can't go around the check. Every payment is checked first (who is
really being paid, is this bill a repeat, does the invoice try to trick the agent), then paid from a vault the agent
can't touch, held for the owner, or refused.

\`\`\`bash
npm install @wardy-agent/agent-kit
\`\`\`

\`\`\`ts
import { wardyPlugin } from "@wardy-agent/agent-kit";

agent.use(wardyPlugin({ apiUrl, agentToken, ownerId }));
\`\`\`

## Try it against the live sandbox (test money, no keys)

\`\`\`bash
curl -s -X POST ${LIVE}/v1/sandbox
\`\`\`

Use the \`agentToken\` it returns, \`apiUrl: "${LIVE}"\` and \`ownerId: "demo-owner"\`. Sandboxes are cleared after two idle
hours. To run your own Wardy Agent, see the project repository.

MIT licensed.
`,
  },
  {
    dir: "x402",
    name: "@wardy-agent/x402",
    description: "A fetch for AI agents: when a seller answers 402 (x402 or pay.sh), Wardy Agent checks who is being paid before any money moves.",
    entry: ["packages/x402/src/client.ts"],
    main: "packages/x402/src/client.js",
    dependencies: ["zod"],
    keywords: ["x402", "pay.sh", "solana", "ai-agent", "payments", "security"],
    readme: `# @wardy-agent/x402

A drop-in \`fetch\` for AI agents that buy APIs over x402 or pay.sh. When a seller answers "402, pay me", the offer goes to
Wardy Agent first: a lookalike payee, a repeated bill or a price jump is refused before any money moves. Only a checked
payment is signed.

\`\`\`bash
npm install @wardy-agent/x402
\`\`\`

\`\`\`ts
import { createWardyFetch, WardyRefusal } from "@wardy-agent/x402";

const fetch = createWardyFetch({ wardyUrl, agentToken });
try {
  const data = await fetch("https://seller.example/price");
} catch (error) {
  if (error instanceof WardyRefusal) console.log(error.answer.decision, error.answer.reasons);
}
\`\`\`

Try it against the live sandbox (test money): \`curl -s -X POST ${LIVE}/v1/sandbox\` gives an \`agentToken\`; use
\`wardyUrl: "${LIVE}"\`.

MIT licensed.
`,
  },
  {
    dir: "mcp",
    name: "@wardy-agent/mcp",
    description: "MCP server for Claude, Cursor and any MCP client: the agent's only pay tool goes through a Wardy Agent check.",
    entry: ["apps/mcp/src/index.ts"],
    main: "apps/mcp/src/index.js",
    bin: "wardy-agent-mcp",
    dependencies: ["@modelcontextprotocol/sdk", "zod"],
    keywords: ["mcp", "model-context-protocol", "claude", "solana", "ai-agent", "payments", "security"],
    readme: `# @wardy-agent/mcp

An MCP server that gives an AI agent four tools and no keys: \`wardy_pay\` (the only way to send money), \`wardy_status\`,
\`wardy_check\` and \`wardy_network_lookup\`. Every payment is checked by Wardy Agent before money moves.

Add it to Claude Code, Claude Desktop, Cursor or any MCP client:

\`\`\`json
{
  "mcpServers": {
    "wardy-agent": {
      "command": "npx",
      "args": ["-y", "@wardy-agent/mcp"],
      "env": { "WARDY_API_URL": "${LIVE}", "WARDY_AGENT_TOKEN": "<agentToken>", "WARDY_OWNER_ID": "demo-owner" }
    }
  }
}
\`\`\`

Get a sandbox \`agentToken\` (test money) with \`curl -s -X POST ${LIVE}/v1/sandbox\`. Then ask your agent: "Use wardy_pay
to pay 2 USDC to EZCPGKVfHXF493FfQuf9U85L6hBUTVB2yzocvz3yC7Ju for invoice 77." You should see BLOCK: it's a lookalike of
a supplier the demo owner pays.

MIT licensed.
`,
  },
];

rmSync(OUT, { recursive: true, force: true });
for (const pack of PACKS) {
  const dir = join(OUT, pack.dir);
  const dist = join(dir, "dist");
  mkdirSync(dist, { recursive: true });
  execFileSync(
    join(ROOT, "node_modules/.bin/tsc"),
    [
      "--ignoreConfig",
      ...pack.entry.map((file) => join(ROOT, file)),
      "--outDir", dist, "--rootDir", ROOT,
      "--target", "ES2023", "--module", "NodeNext", "--moduleResolution", "NodeNext",
      "--declaration", "--strict", "--skipLibCheck", "--esModuleInterop", "--types", "node",
      "--rewriteRelativeImportExtensions",
    ],
    { stdio: "inherit" },
  );
  const main = `./dist/${pack.main}`;
  const dependencies = Object.fromEntries(
    pack.dependencies.map((name) => {
      const version = versionOf(name);
      if (!version) throw new Error(`${name} isn't installed, so its version is unknown.`);
      return [name, version];
    }),
  );
  const manifest = {
    name: pack.name,
    version: VERSION,
    description: pack.description,
    license: "MIT",
    type: "module",
    homepage: LIVE,
    keywords: pack.keywords,
    exports: { ".": { types: main.replace(/\.js$/, ".d.ts"), default: main } },
    ...(pack.bin ? { bin: { [pack.bin]: main } } : {}),
    files: ["dist", "README.md", "LICENSE"],
    engines: { node: ">=20" },
    dependencies,
  };
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(dir, "README.md"), pack.readme);
  copyFileSync(join(ROOT, "LICENSE"), join(dir, "LICENSE"));
  console.log(`${pack.name}: ${dir}`);
}
console.log("\nTo publish, after `npm login`: npm publish publish/<name> --access public");
