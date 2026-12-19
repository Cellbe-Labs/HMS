import { describe, expect, it } from "vitest";
import { pantryItemSchema, pantryItemToBody, pantryOrderSchema, pantryOrderToBody } from "./pantry-schemas";

describe("pantry schemas", () => {
  it("sends price in paise and tax in basis points", () => {
    const v = pantryItemSchema.parse({ code: "tea", name: "Tea", category: "BEVERAGE", price: "20.50", taxName: "GST 5%", taxRate: "5", isVeg: true, dietTags: ["SOFT"], isAvailable: true });
    expect(pantryItemToBody(v)).toMatchObject({ code: "TEA", priceMinor: 2050, taxRateBasisPoints: 500, dietTags: ["SOFT"] });
  });

  it("needs a tax name when a rate is given", () => {
    expect(pantryItemSchema.safeParse({ code: "T", name: "Tea", category: "BEVERAGE", price: "20", taxName: "", taxRate: "5", isVeg: true, dietTags: [], isAvailable: true }).success).toBe(false);
  });

  it("keeps only items with a quantity", () => {
    const v = pantryOrderSchema.parse({ orderedFor: "ATTENDANT", quantities: { a: "2", b: "", c: "0" }, notes: "", dietOverride: false, dietOverrideReason: "" });
    expect(pantryOrderToBody(v)).toEqual({ orderedFor: "ATTENDANT", lines: [{ itemId: "a", quantity: 2 }], notes: null, dietOverride: false, dietOverrideReason: null });
  });
});
