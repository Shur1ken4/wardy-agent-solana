// Generates the typed TypeScript client for the vault program from its IDL. Run after `anchor build`.
//   npm run codama
// The renderer writes a whole package; we keep only its source, and add the `.js` import endings NodeNext needs.
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFromRoot } from "codama";
import { rootNodeFromAnchor, type AnchorIdl } from "@codama/nodes-from-anchor";
import { renderVisitor } from "@codama/renderers-js";

const TMP = "packages/providers/src/solana/.codama-out";
const OUT = "packages/providers/src/solana/vault";

const idl = JSON.parse(readFileSync("target/idl/wardy_vault.json", "utf8")) as AnchorIdl;
await createFromRoot(rootNodeFromAnchor(idl)).accept(renderVisitor(TMP, { formatCode: true, deleteFolderBeforeRendering: true }));

rmSync(OUT, { recursive: true, force: true });
renameSync(join(TMP, "src", "generated"), OUT);
rmSync(TMP, { recursive: true, force: true });

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

for (const file of walk(OUT).filter((path) => path.endsWith(".ts"))) {
  const dir = file.slice(0, file.lastIndexOf("/"));
  const text = readFileSync(file, "utf8").replace(/from "(\.{1,2}(?:\/[^"]*)?)"/g, (_all, spec: string) => {
    const target = join(dir, spec);
    const ending = existsSync(target) && statSync(target).isDirectory() ? "/index.js" : ".js";
    return `from "${spec}${ending}"`;
  });
  writeFileSync(file, text);
}
console.log(`Wrote ${OUT}`);
