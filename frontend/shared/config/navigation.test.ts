import { describe, expect, it } from "vitest";
import { NAVIGATION, orderNavigation, ROLE_HOME_GROUPS } from "./navigation";

const labels = (roleKeys: string[]) => orderNavigation(NAVIGATION, roleKeys).map((g) => g.label);

describe("orderNavigation", () => {
  it("puts front desk's groups right after Home", () => {
    expect(labels(["front_desk"]).slice(0, 3)).toEqual([undefined, "Front desk", "Patients"]);
  });

  it("merges several roles in role order without duplicates, then the rest in the usual order", () => {
    const order = labels(["insurance_desk", "billing"]);
    expect(order.slice(0, 3)).toEqual([undefined, "Insurance", "Billing"]);
    expect(order).toHaveLength(NAVIGATION.length);
    const rest = NAVIGATION.map((g) => g.label).filter((l) => l && l !== "Insurance" && l !== "Billing");
    expect(order.slice(3)).toEqual(rest);
  });

  it("keeps the usual order for admin and unknown roles", () => {
    const usual = NAVIGATION.map((g) => g.label);
    expect(labels(["admin"])).toEqual(usual);
    expect(labels(["no_such_role"])).toEqual(usual);
    expect(labels([])).toEqual(usual);
  });

  it("keeps Home first for every role", () => {
    for (const key of Object.keys(ROLE_HOME_GROUPS)) expect(labels([key])[0]).toBeUndefined();
  });

  it("maps roles only to groups that exist", () => {
    const existing = new Set(NAVIGATION.map((g) => g.label));
    for (const groups of Object.values(ROLE_HOME_GROUPS)) for (const label of groups) expect(existing).toContain(label);
  });

  it("gates links on the permission their page needs", () => {
    const item = (group: string, label: string) => NAVIGATION.find((g) => g.label === group)?.items.find((i) => i.label === label);
    expect(item("Accounts", "Shift cash")).toBeUndefined();
    expect(item("Front desk", "Patient messages")).toBeUndefined();
    expect(item("Staff and access", "Users")).toMatchObject({ href: "/settings/users", permission: "users.read" });
    expect(item("Front desk", "Directory")?.permission).toBe("frontdesk.enquiry.read");
    expect(item("Hospital setup", "Services")?.permission).toBe("billing.read");
  });

  it("shows indenting roles only the store pages they use", () => {
    const store = NAVIGATION.find((g) => g.label === "Store")!.items;
    expect(store.filter((i) => i.permission === "inventory.read").map((i) => i.label)).toEqual(["Store overview", "Items", "Indents", "Purchase orders"]);
  });
});
