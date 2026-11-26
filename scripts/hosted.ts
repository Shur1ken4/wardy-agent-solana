// The visitors on a hosted server. A visitor gets a sandbox of their own: the offline demo, on mock ledgers, with nothing
// real behind it, so one visitor's traffic, approvals or freeze never reach another's. Sandboxes live for a while, and
// there's a cap on how many exist at once, so the server can't be filled up. Carried over from the NEAR version's hosted
// server, without its NEAR wallet sign-in: on Solana, a public server is sandboxes only for now.
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { SEED_FEED_FILE } from "@wardy-agent/attack-lab";
import { type Tenancy, type Tenant, wire, type Wiring } from "@wardy-agent/api";
import { parseFeed } from "@wardy-agent/core";
import { OFFLINE_ACCOUNTS } from "@wardy-agent/providers";
import { demoTools } from "./demo-tools.js";

type Inject = Parameters<typeof demoTools>[1];

export interface HostedOptions {
  /** Where sandboxes keep their files. Each gets its own folder, removed when it goes. */
  dataRoot: string;
  webUrl: string;
  maxSandboxes?: number;
  /** Sandboxes one address may hold at once. Past it, that address's oldest makes room, not someone else's. */
  maxSandboxesPerAddress?: number;
  /** Agent requests one sandbox may make in its life. It's a demo, and past this it's cleared away like an idle one. */
  maxSandboxRequests?: number;
  sandboxIdleMs?: number;
  now?: () => number;
}

export type { Wiring };

export interface SandboxCredentials {
  key: string;
  ownerToken: string;
  agentToken: string;
}

interface Sandbox {
  tenant: Tenant;
  agentToken: string;
  lastUsed: number;
  /** Who made it, so one address can't crowd everyone else out. */
  address: string;
  agentRequests: number;
}

const DEFAULT_MAX_SANDBOX_REQUESTS = 2_000;
const PUBLIC_TENANT_VERDICTS = 2_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(24).toString("hex");

export class HostedTenancy implements Tenancy {
  private readonly byOwnerHash = new Map<string, Sandbox>();
  private readonly byAgentHash = new Map<string, Sandbox>();
  private readonly byTenantKey = new Map<string, Sandbox>();
  private inject: Inject = async () => {
    throw new Error("The server isn't listening yet.");
  };

  private constructor(
    private readonly options: HostedOptions,
    private readonly publicTenant: Tenant,
    /** The Network everyone looks up: the demo's anchored seed reports. */
    readonly network: Wiring["network"],
    /** The public tenant's wiring: what answers strangers' checks. */
    readonly publicWiring: Wiring,
  ) {}

  /** The public tenant answers checks from agents with no credential, against the demo's history only. */
  static async create(options: HostedOptions): Promise<HostedTenancy> {
    const wiring = await HostedTenancy.offlineWiring(options, "public");
    return new HostedTenancy(options, { key: "public", service: wiring.service, mode: "offline", earnings: wiring.earnings }, wiring.network, wiring);
  }

  /** Who a credential is, for the dashboard: a visitor's sandbox, or nobody. */
  whoIs(token: string): { kind: "sandbox" } | undefined {
    return token && this.byOwnerHash.has(hash(token)) ? { kind: "sandbox" } : undefined;
  }

  /** A new agent token for this sandbox's agent. The old one stops working. */
  newAgentToken(ownerToken: string): string | undefined {
    const sandbox = ownerToken ? this.byOwnerHash.get(hash(ownerToken)) : undefined;
    if (!sandbox) return undefined;
    const token = newToken();
    this.byAgentHash.delete(hash(sandbox.agentToken));
    sandbox.agentToken = token;
    this.byAgentHash.set(hash(token), sandbox);
    return token;
  }

  private static async offlineWiring(options: HostedOptions, key: string): Promise<Wiring> {
    const dataDir = join(options.dataRoot, "sandboxes", key);
    mkdirSync(dataDir, { recursive: true });
    // The public tenant answers anyone's checks, so it keeps nothing on disk and only its latest verdicts in memory.
    const publicOnly = key === "public" ? { inMemory: { maxVerdicts: PUBLIC_TENANT_VERDICTS } } : {};
    const wiring = await wire(
      { WARDY_MODE: "offline", WARDY_WEB_URL: options.webUrl },
      // A demo must never publish a report about a real account: only the demo's own made-up addresses.
      { dataDir, tenantKey: key, ...publicOnly, mayReport: (payee) => Object.hasOwn(OFFLINE_ACCOUNTS, payee) },
    );
    // So the Network screen has anchored reports to show. They're labelled as seed, and only count offline.
    wiring.reports.merge(parseFeed(readFileSync(SEED_FEED_FILE, "utf8")));
    return wiring;
  }

  /** Demo traffic goes through the real API, so it needs the server's way in once it exists. */
  setInject(inject: Inject) {
    this.inject = inject;
  }

  private now() {
    return this.options.now?.() ?? Date.now();
  }

  async createSandbox(address = ""): Promise<SandboxCredentials> {
    this.sweep();
    const byAge = (sandboxes: Sandbox[]) => sandboxes.sort((a, b) => a.lastUsed - b.lastUsed);
    // One address past its share makes room from its own sandboxes, so it can't push everyone else's out.
    const perAddress = this.options.maxSandboxesPerAddress ?? 5;
    while (address && [...this.byTenantKey.values()].filter((sandbox) => sandbox.address === address).length >= perAddress) {
      const mine = byAge([...this.byTenantKey.values()].filter((sandbox) => sandbox.address === address))[0];
      if (!mine) break;
      this.remove(mine);
    }
    const max = this.options.maxSandboxes ?? 200;
    // Full: the one used longest ago makes room, rather than refusing a new visitor.
    while (this.byTenantKey.size >= max) {
      const oldest = byAge([...this.byTenantKey.values()])[0];
      if (!oldest) break;
      this.remove(oldest);
    }
    const key = `sandbox-${randomBytes(8).toString("hex")}`;
    const ownerToken = newToken();
    const agentToken = newToken();
    const wiring = await HostedTenancy.offlineWiring(this.options, key);
    const demo = demoTools({ ...wiring, agentToken }, (request) => this.inject(request));
    const tenant: Tenant = { key, service: wiring.service, reporting: wiring.reporting, mode: "offline", earnings: this.publicWiring.earnings, ...(demo ? { demo } : {}) };
    const sandbox: Sandbox = { tenant, agentToken, lastUsed: this.now(), address, agentRequests: 0 };
    this.byOwnerHash.set(hash(ownerToken), sandbox);
    this.byAgentHash.set(hash(agentToken), sandbox);
    this.byTenantKey.set(key, sandbox);
    return { key, ownerToken, agentToken };
  }

  get sandboxCount(): number {
    return this.byTenantKey.size;
  }

  private remove(sandbox: Sandbox) {
    for (const map of [this.byOwnerHash, this.byAgentHash]) {
      for (const [tokenHash, value] of map) if (value === sandbox) map.delete(tokenHash);
    }
    this.byTenantKey.delete(sandbox.tenant.key);
    rmSync(join(this.options.dataRoot, "sandboxes", sandbox.tenant.key), { recursive: true, force: true });
  }

  /** Sandboxes nobody has touched for a while go, with their files. */
  sweep() {
    const idle = this.options.sandboxIdleMs ?? 2 * 60 * 60_000;
    for (const sandbox of [...this.byTenantKey.values()]) {
      if (this.now() - sandbox.lastUsed > idle) this.remove(sandbox);
    }
  }

  private touch(sandbox: Sandbox | undefined): Tenant | undefined {
    if (!sandbox) return undefined;
    sandbox.lastUsed = this.now();
    return sandbox.tenant;
  }

  forOwner(token: string): Tenant | undefined {
    if (!token) return undefined;
    return this.touch(this.byOwnerHash.get(hash(token)));
  }

  forAgent(token: string): Tenant | undefined {
    if (!token) return undefined;
    const sandbox = this.byAgentHash.get(hash(token));
    if (!sandbox) return undefined;
    sandbox.agentRequests += 1;
    if (sandbox.agentRequests > (this.options.maxSandboxRequests ?? DEFAULT_MAX_SANDBOX_REQUESTS)) {
      this.remove(sandbox);
      return undefined;
    }
    return this.touch(sandbox);
  }

  byKey(key: string): Tenant | undefined {
    return this.touch(this.byTenantKey.get(key));
  }

  fallback(): Tenant {
    return this.publicTenant;
  }
}
