import { describe, expect, it } from "vitest";
import { receiptKey } from "../src/custody/solanaVault.js";

const SHOP = "EZCP7b88Njt53uLF1CVCFcoG8fTjBvBWis8EF6kcC7Ju";

describe("the vault's receipt per invoice", () => {
  it("is the same for a re-spelt invoice number, so the program refuses the second payment too", () => {
    const first = receiptKey({ to: SHOP, invoiceId: "INV-1142", idempotencyKey: "a" });
    for (const invoiceId of ["inv 1142", "INV_1142 ", "ＩＮＶ-1142"]) expect(receiptKey({ to: SHOP, invoiceId, idempotencyKey: "b" })).toEqual(first);
    expect(receiptKey({ to: SHOP, invoiceId: "INV-1143", idempotencyKey: "a" })).not.toEqual(first);
  });
});
