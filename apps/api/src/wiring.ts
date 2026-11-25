// Picks the real or mock service behind each interface, from WARDY_MODE. Offline needs nothing and touches no
// network. Live refuses to start on anything unsafe, and says which setting is wrong without ever printing one.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AuditLog,
  type ContextAnalyzer,
  createNetworkReport,
  type CustodyProvider,
  generateSigningKey,
  Ledger,
  NetworkQuery,
  OFFLINE_TEST_SIGNING_KEY,
  type OwnerPolicy,
  OwnerPolicySchema,
  PaymentService,
  publicKeyOf,
  publishIfWarranted,
  readAnchorRecord,
  type ReportRules,
  ReportStore,
  SEED_PAYEES,
  ServiceError,
  type AccountFactsSource,
  USDC_ASSET,
  verifyReportEvidence,
  Watchtower,
  whyOwnerCantReport,
} from "@wardy-agent/core";
import {
  type Cluster,
  connect,
  DEFAULT_RPC,
  EarningsLog,
  MockChainData,
  MockContextAnalyzer,
  MockCustody,
  NearAiContextAnalyzer,
  OFFLINE_ACCOUNTS,
  readFlag,
  RECORDED_AI_FINDINGS,
  seedOfflineHistory,
  signerFromJson,
  SolanaChainData,
  SolanaNetworkPublisher,
  SolanaVaultCustody,
  type ChainFreezeResult,
  checkAdoptable,
  sweepToVault,
  topUp,
  type TraceHop,
  traceFunds,
  outflowsNotBy,
  type VaultWatch,
  watchAccount,
  wsUrlFor,
  VaultFreezer,
} from "@wardy-agent/providers";

import { X402Custody, X402Plans } from "@wardy-agent/x402";
import type { Earnings, Reporting } from "./app.js";

export type Mode = "offline" | "devnet";

export const OFFLINE_AGENT_TOKEN = "offline-agent-token";
export const OFFLINE_OWNER_TOKEN = "offline-owner-token";
const DEFAULT_OWNER = "demo-owner";
const MAX_LIVE_BALANCE_USD = 10;
const POLICY_FILE = new URL("../../../config/policy.json", import.meta.url);
/** Written by `npm run setup:devnet`: the vault's owner, its guard key and the demo dollar. No real money. */
export const DEVNET_FILE = ".data/devnet/setup.json";
export const ANCHOR_FILE = fileURLToPath(new URL("../../../config/network-anchor.devnet.json", import.meta.url));
const OFFLINE_FUNDS = { [USDC_ASSET]: "100" };

export interface DevnetSetup {
  cluster: Cluster;
  rpcUrl: string;
  mint: string;
  owner: string;
  ownerKey: number[];
  guardKey: number[];
  vault: string;
  /** Wardy Agent's x402 spender: receives one payment's worth from the vault, then signs the x402 payment. */
  spenderKey?: number[];
}

export function readDevnetSetup(file = DEVNET_FILE): DevnetSetup | null {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as DevnetSetup) : null;
}

export interface Wiring {
  mode: Mode;
  service: PaymentService;
  reports: ReportStore;
  network: NetworkQuery;
  reporting: Reporting;
  custody: CustodyProvider;
  agentToken: string;
  ownerToken: string;
  webUrl: string;
  dataDir: string;
  /** Hires delivered on the Agent Market, each a real job. The Earnings page shows this and nothing made up. */
  earningsLog: EarningsLog;
  earnings(): Earnings;
  /** Devnet: freeze or unfreeze the vault on Solana too. Absent offline, where there's no chain. */
  chainFreeze?: (frozen: boolean) => Promise<ChainFreezeResult>;
  /** Devnet: the public facts a phone needs to show the vault. */
  vault?: { cluster: Cluster; program: string; owner: string; vault: string; mint: string; guard: string };
  /** Devnet: a phone wallet made its own vault with this server's guard. Check it on chain, then pay from it. */
  adoptVault?: (owner: string) => Promise<NonNullable<Wiring["vault"]>>;
  /** x402 offers waiting to be paid, by request id. */
  x402Plans: X402Plans;
  /** Devnet: follow where money paid to a wallet went next. */
  trace?: (wallet: string, since: Date) => Promise<TraceHop>;
  watchtower: Watchtower;
  /** Re-checks paid payees against the network, and the vault for money that left outside Wardy Agent. */
  watchNow: () => Promise<number>;
  /**
   * Devnet: has Solana tell Wardy Agent the moment the vault changes, so money leaving outside it raises an alert in
   * seconds, not at the next minute's look. Returns a stop function. Offline there's no chain: a no-op.
   */
  watchLive: () => () => void;
  /** Devnet: send whatever the x402 spender still holds back to the vault. */
  sweepSpender?: () => Promise<{ returned: string; txHash?: string }>;
}

type Env = Record<string, string | undefined>;

export function loadPolicy(): OwnerPolicy {
  return OwnerPolicySchema.parse(JSON.parse(readFileSync(POLICY_FILE, "utf8")));
}

/** Throw-away secrets for testnet, kept in the git-ignored data folder, so it needs no setup. */
function localSecrets(dataDir: string) {
  const path = join(dataDir, "secrets.json");
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as { signingKey: string; agentToken: string; ownerToken: string };
  const secrets = {
    signingKey: generateSigningKey(),
    agentToken: randomBytes(24).toString("hex"),
    ownerToken: randomBytes(24).toString("hex"),
  };
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(path, `${JSON.stringify(secrets, null, 2)}\n`, { mode: 0o600 });
  return secrets;
}

/** Live mode refuses to start with more at stake than this project should ever hold. Fails closed. */
export async function assertBalanceIsSafe(custody: CustodyProvider, understood: boolean): Promise<void> {
  if (understood || !custody.balanceUsd) return;
  let balance: number;
  try {
    balance = await custody.balanceUsd();
  } catch (error) {
    throw new Error(`Couldn't check the custody balance, so live mode won't start: ${(error as Error).message}`);
  }
  if (balance > MAX_LIVE_BALANCE_USD) {
    throw new Error(
      `The vault holds about ${balance.toFixed(2)} dollars, above the ${MAX_LIVE_BALANCE_USD}-dollar safety limit. ` +
        "Move funds out, or set WARDY_I_UNDERSTAND_RISK=1 if you really mean it.",
    );
  }
}

/** Real attestation when a key is set. Without one, only the deterministic checks read the text. */
function nearAi(env: Env): ContextAnalyzer | undefined {
  const apiKey = env.NEAR_AI_CLOUD_API_KEY;
  if (!apiKey) return undefined;
  return new NearAiContextAnalyzer({
    apiKey,
    model: env.NEAR_AI_MODEL || "z-ai/glm-5.3-flash",
    ...(env.NEAR_AI_CLOUD_BASE_URL ? { baseUrl: env.NEAR_AI_CLOUD_BASE_URL } : {}),
  });
}

export interface WireOverrides {
  dataDir?: string;
  custody?: CustodyProvider;
  /** Offline, the demo owner starts with a past. False gives a clean slate. */
  seedHistory?: boolean;
  anchorFile?: string;
  /** Where testnet's throw-away secrets live, if not with the data. So a fresh ledger can keep the same reporter. */
  secretsDir?: string;
  /** On an instance with many owners, approval links name this one, so the link reaches the right owner. */
  tenantKey?: string;
  /** An owner's limits, instead of config/policy.json. A hosted server gives each owner small testnet ones. */
  policy?: OwnerPolicy;
  /** One private-AI reader shared by many owners, so its daily cap counts them all. */
  analyzer?: ContextAnalyzer;
  /** Account facts from somewhere else: a test's fixed answers, or Solana itself behind the hosted public demo. */
  chainData?: AccountFactsSource;
  /**
   * Which payees this tenant may publish a Network report about. A hosted demo looks real addresses up on Solana, but a
   * demo must never publish a report about a real account, so there only the demo's own names can be reported.
   */
  mayReport?: (payee: string) => boolean;
  /**
   * Keep the ledger and audit log in memory, holding only this many verdicts and lines. For the public demo tenant on a
   * hosted server, which anyone can send checks to: nothing of it is anyone's money, and a file it appends to would only
   * grow. Reports still go to disk.
   */
  inMemory?: { maxVerdicts: number };
  /** Publishes reports as flags on Solana. Devnet only, and only with a vault set up. */
  publisher?: SolanaNetworkPublisher;
  flagFor?: (payee: string, chain: string) => ReturnType<typeof readFlag>;
}

export async function wire(env: Env, overrides: WireOverrides = {}): Promise<Wiring> {
  const mode = (env.WARDY_MODE || "offline") as Mode;
  if (!["offline", "devnet"].includes(mode)) throw new Error(`WARDY_MODE must be offline or devnet, not "${mode}".`);

  const dataDir = overrides.dataDir ?? env.WARDY_DATA_DIR ?? join(".data", mode);
  mkdirSync(dataDir, { recursive: true });
  const policy = overrides.policy ?? loadPolicy();

  let custody: CustodyProvider;
  let spender: ConstructorParameters<typeof X402Custody>[2] = { address: "", signer: null, latestBlockhash: async () => ({ blockhash: "", lastValidBlockHeight: 0n }) };
  let chainData: AccountFactsSource;
  let analyzer: ContextAnalyzer | undefined;
  let signingKey: string;
  let agentToken: string;
  let ownerToken: string;
  let fleetOwnerDefault = DEFAULT_OWNER;
  let publisher: SolanaNetworkPublisher | undefined;
  let freezer: VaultFreezer | undefined;
  let vaultFacts: Wiring["vault"];
  let adoptVault: Wiring["adoptVault"];
  let sweepSpender: Wiring["sweepSpender"];
  let trace: Wiring["trace"];
  let vaultTokenAccount: string | undefined;
  let rpcForWatch: string | undefined;
  let guardAddress: string | undefined;
  let tokenAccountOf: ((vault: string) => Promise<string>) | undefined;
  let restartLiveWatch: (() => void) | undefined;
  let flagFor: ((payee: string, chain: string) => ReturnType<typeof readFlag>) | undefined;
  const seedPayees: readonly string[] = SEED_PAYEES;

  if (mode === "offline") {
    custody = overrides.custody ?? new MockCustody(OFFLINE_FUNDS);
    chainData = overrides.chainData ?? new MockChainData(OFFLINE_ACCOUNTS);
    analyzer = new MockContextAnalyzer(RECORDED_AI_FINDINGS);
    signingKey = OFFLINE_TEST_SIGNING_KEY;
    agentToken = OFFLINE_AGENT_TOKEN;
    ownerToken = OFFLINE_OWNER_TOKEN;
  } else {
    const setup = readDevnetSetup(env.WARDY_DEVNET_FILE || DEVNET_FILE);
    if (!setup && !overrides.custody) throw new Error("No devnet vault yet. Run: npm run setup:devnet");
    const rpcUrl = env.SOLANA_RPC_URL || setup?.rpcUrl || DEFAULT_RPC.devnet;
    custody =
      overrides.custody ??
      new SolanaVaultCustody({
        rpcUrl,
        cluster: "devnet",
        guard: await signerFromJson(JSON.stringify((setup as DevnetSetup).guardKey)),
        owner: (setup as DevnetSetup).owner,
      });
    chainData = overrides.chainData ?? new SolanaChainData({ rpcUrl });
    analyzer = overrides.analyzer ?? nearAi(env);
    const secrets = localSecrets(overrides.secretsDir ?? dataDir);
    signingKey = env.WARDY_SIGNING_KEY || secrets.signingKey;
    agentToken = env.WARDY_AGENT_TOKEN || secrets.agentToken;
    ownerToken = env.WARDY_OWNER_TOKEN || secrets.ownerToken;
    if (setup?.spenderKey) {
      const spenderSigner = await signerFromJson(JSON.stringify(setup.spenderKey));
      const rpcForBlockhash = connect(rpcUrl);
      spender = {
        address: spenderSigner.address,
        signer: spenderSigner,
        latestBlockhash: async () => (await rpcForBlockhash.rpc.getLatestBlockhash({ commitment: "confirmed" }).send()).value,
      };
    }
    if (setup) {
      fleetOwnerDefault = setup.owner;
      const guard = await signerFromJson(JSON.stringify(setup.guardKey));
      const reader = connect(rpcUrl);
      publisher = overrides.publisher ?? new SolanaNetworkPublisher({ rpcUrl, cluster: "devnet", reporter: guard, vaultOwner: setup.owner });
      // The demo key made the vault and can mint demo dollars. Once a phone owns the vault, it can't unfreeze it.
      const demoKey = await signerFromJson(JSON.stringify(setup.ownerKey));
      const demoOwns = demoKey.address === setup.owner;
      freezer = new VaultFreezer({ rpcUrl, cluster: "devnet", owner: setup.owner, guard, ...(demoOwns ? { ownerKey: demoKey } : {}) });
      vaultFacts = { cluster: "devnet", program: "BmeXNgpaPmGo1F1XCnQuAByXFc2NGuvd3KsjWzyjg1BZ", owner: setup.owner, vault: setup.vault, mint: setup.mint, guard: guard.address };
      const setupFile = env.WARDY_DEVNET_FILE || DEVNET_FILE;
      trace = (wallet, since) => traceFunds(wallet, { rpcUrl, mint: setup.mint, since, hops: 2, perHop: 4 });
      rpcForWatch = rpcUrl;
      guardAddress = guard.address;
      const { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } = await import("@solana-program/token");
      const { address: toAddress } = await import("@solana/kit");
      tokenAccountOf = async (vault) => (await findAssociatedTokenPda({ mint: toAddress(setup.mint), owner: toAddress(vault), tokenProgram: TOKEN_PROGRAM_ADDRESS }))[0];
      vaultTokenAccount = await tokenAccountOf(setup.vault);
      if (setup.spenderKey) {
        const spenderKey = await signerFromJson(JSON.stringify(setup.spenderKey));
        sweepSpender = async () => {
          const { returned, txHash } = await sweepToVault(reader, { spender: spenderKey, guard, mint: setup.mint, vault: (vaultFacts as NonNullable<Wiring["vault"]>).vault });
          return { returned: (Number(returned) / 1e6).toString(), ...(txHash ? { txHash } : {}) };
        };
      }
      adoptVault = async (owner: string) => {
        const { vault } = await checkAdoptable(reader, owner, { guard: guard.address, mint: setup.mint });
        (baseCustody as SolanaVaultCustody).setOwner?.(owner);
        publisher?.setVaultOwner(owner);
        freezer?.setOwner(owner, demoKey.address === owner ? demoKey : undefined);
        await topUp(reader, demoKey, setup.mint, vault, 10_000_000n).catch(() => null);
        writeFileSync(setupFile, `${JSON.stringify({ ...setup, owner, vault }, null, 2)}\n`, { mode: 0o600 });
        // From now on the watchtower watches the phone's vault.
        vaultTokenAccount = await (tokenAccountOf as (vault: string) => Promise<string>)(vault);
        restartLiveWatch?.();
        vaultFacts = { ...(vaultFacts as NonNullable<Wiring["vault"]>), owner, vault };
        return vaultFacts;
      };
      // Only this server's own flags: they're the ones its vaults refuse on chain. A stranger's flag isn't evidence.
      flagFor = overrides.flagFor ?? ((payee, chain) => (chain === "solana" ? readFlag(reader, payee, guard.address) : Promise.resolve(null)));
    }
    await assertBalanceIsSafe(custody, env.WARDY_I_UNDERSTAND_RISK === "1");
  }

  // Auto-freeze is on wherever money is real (devnet here), and off in the offline demo, which plays attacks in a row.
  const autoFreeze = env.WARDY_AUTO_FREEZE ? env.WARDY_AUTO_FREEZE === "1" : mode !== "offline";
  const watchtower = new Watchtower(overrides.inMemory ? undefined : join(dataDir, "watchtower.jsonl"), undefined, autoFreeze);
  // The vault monitor watches from the first time it ran here: what happened before isn't this ledger's to explain.
  const sinceFile = join(dataDir, "watching-since.txt");
  if (!existsSync(sinceFile)) writeFileSync(sinceFile, new Date().toISOString());
  const watchingSince = new Date(readFileSync(sinceFile, "utf8").trim());
  const x402Plans = new X402Plans();
  const baseCustody = custody;
  custody = new X402Custody(baseCustody, x402Plans, spender);

  const reports = new ReportStore(join(dataDir, "network", "reports.jsonl"));
  const ledger = overrides.inMemory ? new Ledger(undefined, { maxVerdicts: overrides.inMemory.maxVerdicts }) : new Ledger(join(dataDir, "ledger.jsonl"));
  const audit = overrides.inMemory ? new AuditLog(undefined, { keep: overrides.inMemory.maxVerdicts * 2 }) : new AuditLog(join(dataDir, "audit.jsonl"));
  // The offline demo is always the demo owner. A real account in .env would make the public demo credentials fail.
  const fleetOwnerId = env.WARDY_OWNER_ID || fleetOwnerDefault;
  if (mode === "offline" && overrides.seedHistory !== false && ledger.knownPayees(fleetOwnerId).length === 0) {
    seedOfflineHistory(ledger, fleetOwnerId, new Date());
  }

  const reportRules: ReportRules = {
    trustedReporters: new Set([await publicKeyOf(signingKey)]),
    verifyEvidence: verifyReportEvidence,
    allowSeedReports: mode === "offline",
  };
  const anchorFile = overrides.anchorFile ?? ANCHOR_FILE;
  const network = new NetworkQuery(reports, reportRules, () => readAnchorRecord(anchorFile));

  const webUrl = env.WARDY_WEB_URL || "http://localhost:5173";
  const flagLog = join(dataDir, "network", "onchain.jsonl");
  /** In the background, so a BLOCK answers at once. The signed report stands whether or not the flag lands. */
  const flagOnChain = (reportId: string) => {
    const report = reports.all().find((candidate) => candidate.reportId === reportId);
    if (!publisher || !report) return;
    void publisher.flag(report).then((result) => {
      mkdirSync(join(dataDir, "network"), { recursive: true });
      appendFileSync(flagLog, `${JSON.stringify({ reportId, payee: report.payee, at: new Date().toISOString(), ...result })}\n`);
    });
  };
  const service = new PaymentService({
    ledger,
    audit,
    seedPayees,
    chainData,
    ...(analyzer ? { analyzer } : {}),
    reportsFor: (payee, chain) => reports.reportsFor(payee, chain),
    ...(flagFor ? { flagFor } : {}),
    watchFor: (payee) => watchtower.signalsFor(payee),
    reportRules,
    onBlocked: async (verdict) => {
      if (overrides.mayReport && !overrides.mayReport(verdict.payee)) return undefined;
      const reportId = await publishIfWarranted(reports, verdict, { signingKey, createdAt: new Date().toISOString() });
      if (reportId) {
        flagOnChain(reportId);
        // If the owner paid this payee before, they hear about it now, not at the next look.
        void recheckPaid(verdict.payee).catch(() => 0);
      }
      return reportId;
    },
    signingKey,
    custody,
    fleetOwnerId,
    policy,
    // After the #, because browsers never send that part to a server, so the token stays out of every request log.
    approvalUrl: (verdictId, token) => `${webUrl}/approve/${verdictId}#token=${token}${overrides.tenantKey ? `&t=${overrides.tenantKey}` : ""}`,
  });
  // The watchtower sees every payment decision. Several refusals in a few minutes freeze everything at once.
  service.on("verdict", (verdict) => {
    const { freeze } = watchtower.observe(verdict);
    if (freeze && !service.isFrozen()) {
      service.freeze();
      void chainFreezeFn?.(true);
    }
  });
  const chainFreezeFn = freezer ? (frozen: boolean) => (freezer as VaultFreezer).set(frozen) : undefined;

  /** A payee the owner paid before that is now reported, or flagged on Solana. `only` narrows it to one payee. */
  const recheckPaid = async (only?: string): Promise<number> =>
    (
      await watchtower.recheckPaid(
        service.paidPayees().filter((payee) => !only || payee.accountId === only),
        async (payee) => {
          const lookup = await network.lookup(payee.accountId, payee.chain);
          const flag = flagFor ? await flagFor(payee.accountId, payee.chain) : null;
          return Boolean(lookup?.reported || (flag && !flag.revoked));
        },
      )
    ).length;

  /** Money that left the vault without Wardy Agent: the owner, or someone with the owner's key. */
  let checkingOutflows: Promise<number> | null = null;
  const checkOutflows = (): Promise<number> => {
    // A notification and the minute's look can arrive together: one look at a time is enough.
    checkingOutflows ??= (async () => {
      let raised = 0;
      if (!vaultTokenAccount || !rpcForWatch) return raised;
      const outflows = await outflowsNotBy({
        rpcUrl: rpcForWatch,
        vaultTokenAccount,
        known: service.ownTransactions(),
        since: watchingSince,
        ...(guardAddress ? { guard: guardAddress } : {}),
      });
      for (const outflow of outflows) {
        const alert = watchtower.raise({
          kind: "vault_outflow",
          severity: "critical",
          payee: outflow.destination,
          title: "Money left the vault without Wardy Agent",
          detail: `${outflow.amount} went out in a transaction Wardy Agent didn't send. If that wasn't you, press Incident now.`,
          link: `https://explorer.solana.com/tx/${outflow.tx}?cluster=devnet`,
        });
        if (alert) raised += 1;
      }
      return raised;
    })().finally(() => {
      checkingOutflows = null;
    });
    return checkingOutflows;
  };

  const watchNow = async (): Promise<number> => (await recheckPaid()) + (await checkOutflows());

  const watchLive = (): (() => void) => {
    if (!rpcForWatch) return () => undefined;
    const wsUrl = env.SOLANA_WS_URL || wsUrlFor(rpcForWatch);
    let current: VaultWatch | null = null;
    const start = () => {
      current?.stop();
      current = vaultTokenAccount ? watchAccount({ wsUrl, account: vaultTokenAccount, onChange: () => void checkOutflows().catch(() => 0) }) : null;
    };
    restartLiveWatch = start;
    start();
    return () => {
      restartLiveWatch = undefined;
      current?.stop();
    };
  };

  const reporting: Reporting = {
    report: async (verdict) => {
      const refused = whyOwnerCantReport(verdict);
      if (refused) throw new ServiceError(409, "cannot_report", refused);
      if (overrides.mayReport && !overrides.mayReport(verdict.payee)) {
        throw new ServiceError(409, "cannot_report", "This demo reports only its own demo addresses, never a real Solana account.");
      }
      const reporter = await publicKeyOf(signingKey);
      if (reports.reportsFor(verdict.payee, verdict.chain).some((report) => report.reporter === reporter && !report.revokedAt)) {
        throw new ServiceError(409, "already_reported", "This payee already has a live report from you.");
      }
      const report = await createNetworkReport(verdict, { signingKey, createdAt: new Date().toISOString(), ownerConfirmed: true });
      reports.add(report);
      service.markReported(verdict.verdictId, report.reportId);
      flagOnChain(report.reportId);
      void recheckPaid(verdict.payee).catch(() => 0);
      return report.reportId;
    },
    revoke: (reportId) => reports.revoke(reportId, new Date().toISOString(), signingKey),
  };
  // Sales are kept on disk even where the ledger isn't: a hire is real money, and a restart mustn't forget it.
  const earningsLog = new EarningsLog(join(dataDir, "market", "earnings.jsonl"));
  return {
    mode,
    service,
    reports,
    network,
    reporting,
    custody,
    agentToken,
    ownerToken,
    webUrl,
    dataDir,
    earningsLog,
    earnings: () => earningsLog.summary(),
    ...(freezer ? { chainFreeze: (frozen: boolean) => (freezer as VaultFreezer).set(frozen) } : {}),
    ...(vaultFacts ? { get vault() { return vaultFacts; } } : {}),
    ...(adoptVault ? { adoptVault } : {}),
    x402Plans,
    ...(sweepSpender ? { sweepSpender } : {}),
    ...(trace ? { trace } : {}),
    watchtower,
    watchNow,
    watchLive,
  };
}
