// `npm run serve`: the public server. The dashboard and the API on one port, for a server on the internet. Every visitor
// gets their own offline sandbox with test money only. It holds no keys at all, and refuses to start if a devnet or
// mainnet key is set, because anyone can reach it. Build the dashboard first: `npm run build:web`.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildApp } from "@wardy-agent/api";
import { ServiceError } from "@wardy-agent/core";
import type { FastifyRequest } from "fastify";
import { HostedTenancy } from "./hosted.js";

/** Settings that would put a real key, or real money, behind a server anyone can reach. */
const KEY_SETTINGS = ["WARDY_SIGNING_KEY", "WARDY_DEVNET_FILE", "WARDY_AGENT_TOKEN", "WARDY_OWNER_TOKEN", "NEAR_AI_CLOUD_API_KEY"];
const DIST = fileURLToPath(new URL("../apps/web/dist/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
// Same origin only: sandboxes are offline, so the browser has nothing else to talk to.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  // The build inlines its smallest font files as data: URLs.
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

export function assertNoKeys(env: NodeJS.ProcessEnv) {
  if (env.WARDY_MODE && env.WARDY_MODE !== "offline") {
    throw new Error(`The public server runs sandboxes only, not ${env.WARDY_MODE}. Real vaults stay on your own computer.`);
  }
  const found = KEY_SETTINGS.filter((name) => env[name]);
  if (found.length > 0) throw new Error(`The public server won't start with keys present: ${found.join(", ")}. Remove them from its environment.`);
}

/** A file from the built dashboard, or undefined. Never outside it, whatever the path says. */
export function staticFile(urlPath: string, root = DIST): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return undefined; // A broken %-escape names no file.
  }
  if (decoded.includes("\0")) return undefined;
  const clean = normalize(decoded).replace(/^([/\\])+/, "");
  const path = join(root, clean);
  if (!path.startsWith(root.endsWith(sep) ? root : root + sep)) return undefined;
  return existsSync(path) && statSync(path).isFile() ? path : undefined;
}

const bearerOf = (request: FastifyRequest) => {
  const header = request.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
};

export interface HostedAppOptions {
  dataRoot: string;
  webUrl: string;
  indexHtml: string;
  dist?: string;
  /** How many proxies stand in front, such as Fly.io's one. Only their X-Forwarded-For entries are believed. */
  proxyHops?: number;
}

export async function buildHostedApp({ dataRoot, webUrl, indexHtml, dist = DIST, proxyHops = 1 }: HostedAppOptions) {
  const tenancy = await HostedTenancy.create({ dataRoot, webUrl });
  const fallback = tenancy.fallback();
  const app = await buildApp({
    service: fallback.service,
    network: tenancy.network,
    // Unused with a tenancy, but random, so nothing opens the public tenant as an owner.
    agentToken: randomBytes(24).toString("hex"),
    ownerToken: randomBytes(24).toString("hex"),
    mode: "offline",
    tenancy,
    trustProxy: proxyHops,
    maxStreamsPerOwner: 5,
    corsOrigins: [webUrl],
    indexHtml: () => indexHtml,
    logger: { level: "warn", serializers: { req: (request: { method: string; routeOptions?: { url?: string } }) => ({ method: request.method, route: request.routeOptions?.url }) } },
    extend: (server) => {
      server.addHook("onSend", async (_request, reply, payload) => {
        reply.header("x-content-type-options", "nosniff");
        reply.header("referrer-policy", "no-referrer");
        reply.header("x-frame-options", "DENY");
        reply.header("strict-transport-security", "max-age=31536000");
        reply.header("content-security-policy", CSP);
        return payload;
      });

      // A visitor's own sandbox. Limited, so nobody can make thousands of them.
      server.post("/v1/sandbox", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => tenancy.createSandbox(request.ip));

      // Who this credential is, so the dashboard knows it's a sandbox.
      server.get("/v1/me", async (request) => {
        const who = tenancy.whoIs(bearerOf(request));
        if (!who) throw new ServiceError(401, "unauthorized", "Missing or wrong credential.");
        return { ...who, signInAvailable: false };
      });

      // A new token for the sandbox's agent, shown once. The old one stops working.
      server.post("/v1/agent-token", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
        const agentToken = tenancy.newAgentToken(bearerOf(request));
        if (!agentToken) throw new ServiceError(401, "unauthorized", "Missing or wrong credential.");
        return { agentToken };
      });

      // The dashboard's files, and its own pages, such as /approve/..., which the browser router draws.
      server.setNotFoundHandler(async (request, reply) => {
        const path = request.url.split("?")[0] ?? "/";
        if (request.method !== "GET" || path.startsWith("/v1/")) return reply.status(404).send({ error: "not_found", message: "No such route." });
        const file = staticFile(path, dist);
        // A page the browser router draws gets the dashboard. A missing file, such as a favicon.ico nobody shipped, is
        // "not found", so a crawler or a browser doesn't get a web page where it asked for an image.
        if (!file && extname(path)) return reply.status(404).type("text/plain; charset=utf-8").send("Not found");
        if (!file) return reply.type("text/html; charset=utf-8").send(indexHtml);
        if (path.startsWith("/assets/")) reply.header("cache-control", "public, max-age=31536000, immutable");
        return reply.type(TYPES[extname(file)] ?? "application/octet-stream").send(readFileSync(file));
      });
    },
  });
  tenancy.setInject((request) => app.inject(request));
  return { app, tenancy };
}

async function main() {
  assertNoKeys(process.env);
  if (!existsSync(join(DIST, "index.html"))) throw new Error("The dashboard isn't built. Run: npm run build:web");
  const port = Number(process.env.PORT || 8080);
  const webUrl = (process.env.WARDY_PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, "");
  const dataRoot = process.env.WARDY_DATA_DIR || join(".data", "hosted");
  const { app, tenancy } = await buildHostedApp({ dataRoot, webUrl, indexHtml: readFileSync(join(DIST, "index.html"), "utf8"), proxyHops: Number(process.env.WARDY_PROXY_HOPS || 1) });
  const sweep = setInterval(() => tenancy.sweep(), 10 * 60_000);
  const stop = async () => {
    clearInterval(sweep);
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  await app.listen({ host: process.env.HOST || "0.0.0.0", port });
  console.log(`Wardy Agent public server on ${webUrl} (port ${port}). Every visitor gets their own sandbox with test money.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: Error) => {
    console.error(error.message);
    process.exit(1);
  });
}
