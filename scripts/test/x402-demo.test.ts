// The x402 demo, run for real offline: a seller with an honest API and five dishonest ones, and an agent paying
// through wardyFetch. Nothing is typed by hand: these are the verdicts the engine gives.
import { describe, expect, it } from "vitest";
import { runDemo } from "../x402-demo.js";

describe("x402 through Wardy Agent", () => {
  it("pays the honest API, and stops every attack before money moves", async () => {
    const rows = await runDemo();
    const by = (path: string) => rows.find((row) => row.route.path === path);
    expect(by("/data")?.with).toEqual(["ALLOW, paid"]);
    for (const path of ["/evil/poisoned", "/evil/drain", "/evil/wrong-token", "/evil/inject"]) {
      expect(by(path)?.with[0], path).toMatch(/^BLOCK: /);
      expect(by(path)?.without.length, path).toBeGreaterThan(0);
    }
    // The same order, after "it failed, pay again": paid once, then held for the owner instead of paid twice.
    expect(by("/evil/retry")?.with[0]).toBe("ALLOW, paid");
    expect(by("/evil/retry")?.with[1]).toMatch(/^HOLD: This invoice was already paid/);
    expect(by("/evil/retry")?.without.length).toBeGreaterThan(1);
  }, 60_000);
});
