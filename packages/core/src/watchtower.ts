// The watchtower: what Wardy Agent notices between payments, and acts on before anyone announces anything.
//   targeted payee: two or more different addresses imitate the same payee within a day. The company may have been
//     hacked or is being targeted, so payments to it wait for the owner for a day.
//   under attack: several BLOCKs in a few minutes. The agent is being fed scams; payments freeze on their own.
//   payee went bad: someone the owner paid before is now reported or flagged as a scam.
//   money left outside Wardy: the vault paid out something Wardy Agent didn't (see the vault monitor).
// Rules only, no AI. Every alert is kept, so the owner sees what happened while they were away.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { makeSignal } from "./config.js";
import type { Signal, Verdict } from "./types.js";

export type AlertKind = "payee_targeted" | "under_attack" | "payee_went_bad" | "vault_outflow";

export interface WatchAlert {
  id: string;
  kind: AlertKind;
  at: string;
  severity: "high" | "critical";
  title: string;
  detail: string;
  payee?: string;
  /** What Wardy Agent did about it on its own, if anything. */
  action?: string;
  link?: string;
  /** Keeps one alert per subject and period, such as one "under attack" an hour. Not shown. */
  dedupe?: string;
}

export const WATCH = {
  /** Different imitations of one payee, within the window, before it counts as targeted. */
  targetedImitations: 2,
  targetedWindowHours: 24,
  /** How long payments to a targeted payee wait for the owner. */
  targetedHoldHours: 24,
  attackBlocks: 3,
  attackWindowMinutes: 10,
} as const;

export class Watchtower extends EventEmitter<{ alert: [WatchAlert] }> {
  private readonly alerts: WatchAlert[] = [];
  private readonly seenVerdicts = new Set<string>();
  /** Imitations seen, by the payee they imitate: imitating address and when. */
  private readonly imitations = new Map<string, { address: string; at: number }[]>();
  private readonly targetedUntil = new Map<string, number>();
  private readonly blocks: number[] = [];
  private readonly alerted = new Set<string>();

  constructor(
    private readonly file?: string,
    private readonly now: () => Date = () => new Date(),
    /** Off in the offline demo, which plays attacks in a row on purpose: the alert still shows. */
    private readonly autoFreeze = true,
  ) {
    super();
    if (file && existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
        try {
          const alert = JSON.parse(line) as WatchAlert;
          this.alerts.push(alert);
          this.alerted.add(this.key(alert));
          if (alert.kind === "payee_targeted" && alert.payee) {
            this.targetedUntil.set(alert.payee, Date.parse(alert.at) + WATCH.targetedHoldHours * 3_600_000);
          }
        } catch {
          // A damaged line is skipped, never trusted.
        }
      }
    }
  }

  private key(alert: Pick<WatchAlert, "kind" | "payee" | "link" | "dedupe">): string {
    return `${alert.kind}:${alert.payee ?? ""}:${alert.link ?? ""}:${alert.dedupe ?? ""}`;
  }

  /** Records an alert once per subject. Returns it, or null if it was already raised. */
  raise(alert: Omit<WatchAlert, "id" | "at">): WatchAlert | null {
    const key = this.key(alert);
    if (this.alerted.has(key)) return null;
    this.alerted.add(key);
    const full: WatchAlert = { id: randomUUID(), at: this.now().toISOString(), ...alert };
    this.alerts.push(full);
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${JSON.stringify(full)}\n`);
    }
    // Pushed to every open dashboard and phone at once.
    this.emit("alert", full);
    return full;
  }

  list(limit = 50): WatchAlert[] {
    return [...this.alerts].reverse().slice(0, limit);
  }

  /**
   * Called with every pay verdict. Returns what to do now: freeze for an attack in progress. Each verdict counts once,
   * however many times it's updated afterwards.
   */
  observe(verdict: Verdict): { freeze: boolean; alerts: WatchAlert[] } {
    const raised: WatchAlert[] = [];
    if (verdict.mode !== "pay" || this.seenVerdicts.has(verdict.verdictId)) return { freeze: false, alerts: raised };
    this.seenVerdicts.add(verdict.verdictId);
    const now = this.now().getTime();

    // Imitations of a payee the owner really pays.
    const imitation = verdict.signals.find((signal) => signal.detector === "lookalike" && typeof signal.evidence.lookalikeOf === "string");
    if (imitation) {
      const target = imitation.evidence.lookalikeOf as string;
      const recent = (this.imitations.get(target) ?? []).filter((entry) => now - entry.at < WATCH.targetedWindowHours * 3_600_000);
      if (!recent.some((entry) => entry.address === verdict.payee)) recent.push({ address: verdict.payee, at: now });
      this.imitations.set(target, recent);
      if (recent.length >= WATCH.targetedImitations) {
        this.targetedUntil.set(target, now + WATCH.targetedHoldHours * 3_600_000);
        const alert = this.raise({
          kind: "payee_targeted",
          severity: "high",
          payee: target,
          title: "A payee you pay is being imitated",
          detail: `${recent.length} different addresses posed as this payee in the last day. It may have been hacked. Payments to it wait for you for ${WATCH.targetedHoldHours} hours: check with them another way before approving.`,
          action: `Holding payments to it for ${WATCH.targetedHoldHours} hours`,
        });
        if (alert) raised.push(alert);
      }
    }

    // Several refusals in a few minutes: the agent is being fed scams. Stop everything.
    if (verdict.decision === "BLOCK" && !verdict.signals.some((signal) => signal.code === "POLICY_FROZEN")) {
      this.blocks.push(now);
      const recentBlocks = this.blocks.filter((at) => now - at < WATCH.attackWindowMinutes * 60_000);
      this.blocks.splice(0, this.blocks.length, ...recentBlocks);
      if (recentBlocks.length >= WATCH.attackBlocks) {
        const alert = this.raise({
          kind: "under_attack",
          severity: "critical",
          title: "Your agent is under attack",
          detail: `${recentBlocks.length} payments were refused in ${WATCH.attackWindowMinutes} minutes. Something is feeding your agent scams.`,
          action: this.autoFreeze ? "Froze all payments" : "Auto-freeze is off here, so nothing was frozen",
          dedupe: new Date(now).toISOString().slice(0, 13), // One alert per hour at most.
        });
        if (alert) {
          raised.push(alert);
          return { freeze: this.autoFreeze, alerts: raised };
        }
      }
    }
    return { freeze: false, alerts: raised };
  }

  /**
   * Payees the owner really paid, looked up again. One that is now reported or flagged raises one alert, ever.
   * `isBad` answers from the Wardy Network and the chain; a lookup that fails counts as "not bad", never as bad.
   */
  async recheckPaid(payees: readonly { accountId: string; chain: string; paidCount: number }[], isBad: (payee: { accountId: string; chain: string }) => Promise<boolean>): Promise<WatchAlert[]> {
    const raised: WatchAlert[] = [];
    for (const payee of payees) {
      if (!(await isBad(payee).catch(() => false))) continue;
      const alert = this.raise({
        kind: "payee_went_bad",
        severity: "critical",
        payee: payee.accountId,
        title: "A payee you paid is now reported as a scam",
        detail: `You paid it ${payee.paidCount === 1 ? "once" : `${payee.paidCount} times`}. New payments to it are refused. Check what you paid it.`,
        action: "Refusing new payments to it",
      });
      if (alert) raised.push(alert);
    }
    return raised;
  }

  /** A signal for a payment to a payee that is being imitated right now. */
  signalsFor(payee: string): Signal[] {
    const until = this.targetedUntil.get(payee);
    if (!until || until < this.now().getTime()) return [];
    return [
      makeSignal("WATCHTOWER_PAYEE_TARGETED", "Other addresses are posing as this payee right now. Check with them another way before paying.", {
        until: new Date(until).toISOString(),
      }),
    ];
  }
}
