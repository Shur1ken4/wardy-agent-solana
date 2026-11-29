// A judge reads the README first and follows it literally, so these keep it true: every command exists, every link
// resolves, and no result in it was typed by hand.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { withResults } from "../readme-results.js";

const readme = readFileSync("README.md", "utf8");
const DOCS = ["README.md", "AGENTS.md", ...readdirSync("docs").filter((name) => name.endsWith(".md")).map((name) => join("docs", name))];
const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;
const latest = readFileSync("apps/attack-lab/results/latest.md", "utf8");
const devnet = JSON.parse(readFileSync("config/devnet.json", "utf8")) as { program: string };

describe("the README", () => {
  it("has its sections, in order", () => {
    const headings = [...readme.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    expect(headings).toEqual([
      "For judges: each criterion and where to check it",
      "The problem",
      "How it works",
      "Try it in 2 minutes (no keys, no funds)",
      "Works with Solana's agent tools",
      "On Solana devnet",
      "The owner's phone",
      "Do X, see Y",
      "Attack Lab results",
      "What's proven vs what's trusted",
      "Built before vs during Dev3pack",
      "Related work and credits",
      "Libraries and AI-written code",
      "License",
    ]);
  });

  it("has at least 8 'do X, see Y' rows", () => {
    const section = readme.slice(readme.indexOf("## Do X, see Y"), readme.indexOf("## Attack Lab results"));
    expect(section.match(/^\| (?!Do this|---)/gm)?.length).toBeGreaterThanOrEqual(8);
  });

  it("its results table is exactly what the committed run says", () => {
    expect(readme).toBe(withResults(readme));
  });

  it("its expected demo output is what the lab really prints", () => {
    const summary = /^Lost without Wardy Agent: (.+?)\. Lost with Wardy Agent: (.+?)\. Honest payments passed: (.+?)\. False blocks: (\d+)\.$/m.exec(latest);
    expect(summary).not.toBeNull();
    const [, without, withIt, honest, blocks] = summary as RegExpExecArray;
    expect(readme).toContain(`Lost without Wardy Agent: ${without} · Lost with Wardy Agent: ${withIt} · Honest payments passed: ${honest} · False blocks: ${blocks}`);
  });

  it("names the deployed program, and it's the one the code calls", () => {
    expect(readme).toContain(devnet.program);
    expect(readFileSync("programs/wardy_vault/src/lib.rs", "utf8")).toContain(`declare_id!("${devnet.program}")`);
  });

  it("says what was built before and during the hackathon, and links the full results", () => {
    expect(readme).toContain("Built **before**");
    expect(readme).toContain("Built **during** Dev3pack");
    expect(readme).toContain("(apps/attack-lab/results/latest.md)");
  });

  it("lists the libraries and says the code is AI-written", () => {
    expect(readme).toContain("Built with Claude Code");
    expect(existsSync("LICENSE")).toBe(true);
  });

  it("every package the project uses directly is listed", () => {
    const manifests = ["package.json", ...["packages", "apps"].flatMap((dir) => readdirSync(dir).map((name) => join(dir, name, "package.json")))].filter((path) => existsSync(path));
    const used = new Set<string>();
    for (const path of manifests) {
      const manifest = JSON.parse(readFileSync(path, "utf8")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) used.add(name);
    }
    const tooling = new Set(["@scure/base", "axe-core", "puppeteer-core", "@vitejs/plugin-react", "buffer", "@codama/nodes-from-anchor", "@codama/renderers-js"]);
    for (const name of used) {
      if (name.startsWith("@wardy-agent/") || name.startsWith("@types/") || name.startsWith("@fontsource-variable/") || tooling.has(name)) continue;
      expect(readme.includes(name), name).toBe(true);
    }
  });
});

describe.each(DOCS)("%s", (path) => {
  const text = readFileSync(path, "utf8");

  it("every npm command in it exists", () => {
    for (const [, name] of text.matchAll(/npm run (?:--silent )?([a-z][\w:-]*)/g)) {
      expect(scripts[name as string], `npm run ${name}`).toBeDefined();
    }
  });

  it("every link to a file in this repo resolves", () => {
    for (const [, target] of text.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)(?:#[^)]*)?\)/g)) {
      expect(existsSync(resolve(dirname(path), target as string)), target).toBe(true);
    }
  });
});
