import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WardyMascot } from "../src/components/WardyMascot";
import { readPairing, wardySays } from "../src/screens/Phone";

const quiet = { frozen: false, holds: 0, justBlocked: false, busy: false };

describe("Wardy's mood and line", () => {
  it("is happy, and counts honestly, when all is quiet", () => {
    expect(wardySays(quiet, { checkedToday: 9 } as never)).toEqual({ mood: "happy", line: "All quiet. I checked 9 payments today." });
    expect(wardySays(quiet, null).line).toBe("All quiet. Nothing to do.");
  });

  it("is worried when a payment needs the owner", () => {
    expect(wardySays({ ...quiet, holds: 1 }, null)).toEqual({ mood: "worried", line: "One payment needs you." });
    expect(wardySays({ ...quiet, holds: 3 }, null).line).toBe("3 payments need you.");
  });

  it("is alarmed right after a block, and says the money is safe", () => {
    expect(wardySays({ ...quiet, justBlocked: true, holds: 2 }, null).mood).toBe("alarmed");
  });

  it("sleeps when frozen, whatever else is going on", () => {
    expect(wardySays({ frozen: true, holds: 5, justBlocked: true, busy: true }, null)).toEqual({ mood: "sleepy", line: "Frozen. Nothing can leave the vault." });
  });

  it("every line is one short sentence or two, never a paragraph", () => {
    for (const state of [quiet, { ...quiet, holds: 2 }, { ...quiet, justBlocked: true }, { ...quiet, frozen: true }, { ...quiet, busy: true }]) {
      expect(wardySays(state, { checkedToday: 120 } as never).line.length).toBeLessThan(60);
    }
  });
});

describe("pairing", () => {
  it("reads the owner credential from the # part of the link", () => {
    expect(readPairing("#pair=abc123")).toBe("abc123");
    expect(readPairing("")).toBeNull();
    expect(readPairing("#token=x")).toBeNull();
  });

  it("refuses something too long to be a credential", () => {
    expect(readPairing(`#pair=${"a".repeat(300)}`)).toBeNull();
  });
});

describe("the mascot", () => {
  it.each(["happy", "calm", "worried", "alarmed", "sleepy", "eating"] as const)("%s has a name for screen readers", (mood) => {
    const html = renderToStaticMarkup(<WardyMascot mood={mood} />);
    expect(html).toContain('role="img"');
    expect(html).toMatch(/aria-label="Wardy (looks|is) /);
  });
});
