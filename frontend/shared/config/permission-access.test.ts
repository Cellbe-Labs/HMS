import { describe, expect, it } from "vitest";
import { DANGEROUS_PERMISSIONS, menuFor, screensUnlockedBy } from "./permission-access";

describe("permission access", () => {
  it("lists the screens a permission opens", () => {
    const screens = screensUnlockedBy("sysadmin.read");
    expect(screens.map((s) => s.item.href)).toContain("/sysadmin");
    expect(screens[0]?.group).toBe("System");
  });

  it("returns nothing for a permission with no menu screen", () => {
    expect(screensUnlockedBy("made.up")).toEqual([]);
  });

  it("builds the menu from the ticked permissions, always with Home", () => {
    const none = menuFor(new Set());
    expect(none[0]?.items[0]?.href).toBe("/dashboard");
    expect(none.flatMap((g) => g.items).some((i) => i.href === "/sysadmin")).toBe(false);
    const some = menuFor(new Set(["sysadmin.read"]));
    expect(some.find((g) => g.group === "System")?.items.map((i) => i.href)).toContain("/sysadmin");
  });

  it("flags money and access permissions", () => {
    expect(Object.keys(DANGEROUS_PERMISSIONS)).toEqual(expect.arrayContaining(["billing.refunds.create", "roles.update", "audit.read"]));
  });
});
