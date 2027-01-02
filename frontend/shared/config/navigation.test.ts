import { describe, expect, it } from "vitest";
import { NAVIGATION, navOwnerHref, orderNavigation, ROLE_HOME_GROUPS } from "./navigation";

const labels = (roleKeys: string[]) => orderNavigation(NAVIGATION, roleKeys).map((g) => g.label);

describe("navOwnerHref", () => {
  it("keeps pages opened from a stay under Admitted patients", () => {
    for (const path of ["/nursing/handover/a1", "/nursing/intake-output/a1", "/icu/a1", "/diet/admissions/a1", "/diet/admissions/a1/pantry"]) {
      expect(navOwnerHref(path)).toBe("/ipd");
    }
  });

  it("leaves list pages with their own link", () => {
    for (const path of ["/nursing/handover", "/nursing/intake-output", "/icu", "/diet/kitchen", "/ipd/a1"]) {
      expect(navOwnerHref(path)).toBeUndefined();
    }
  });
});

describe("orderNavigation", () => {
  it("puts front desk's groups right after Home", () => {
    expect(labels(["front_desk"]).slice(0, 3)).toEqual([undefined, "Front desk", "Patients"]);
  });

  it("merges several roles in role order without duplicates, then the rest in the usual order", () => {
    const order = labels(["pharmacist", "billing", "insurance_desk"]);
    expect(order.slice(0, 3)).toEqual([undefined, "Pharmacy", "Patients"]);
    expect(order).toHaveLength(NAVIGATION.length);
    const placed = new Set(["pharmacist", "billing", "insurance_desk"].flatMap((r) => ROLE_HOME_GROUPS[r]));
    const rest = NAVIGATION.map((g) => g.label).filter((l) => l && !placed.has(l));
    expect(order.slice(1 + placed.size)).toEqual(rest);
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
    expect(item("Front desk", "Patient messages")).toMatchObject({ href: "/messages" });
    expect(item("Staff and access", "Users")).toMatchObject({ href: "/settings/users", permission: "users.read" });
    expect(item("Front desk", "Directory")?.permission).toBe("frontdesk.enquiry.read");
    expect(item("Billing", "Price list")?.permission).toBe("settings.read");
  });

  it("shows indenting roles only the store pages they use", () => {
    const store = NAVIGATION.find((g) => g.label === "Store")!.items;
    expect(store.filter((i) => i.permission === "inventory.read").map((i) => i.label)).toEqual(["Store overview", "Items", "Indents", "Purchase orders"]);
  });

  it("merges small groups into the desk that runs them", () => {
    const groupLabels = NAVIGATION.map((g) => g.label);
    for (const gone of ["Ambulance", "Mortuary", "Blood bank", "Insurance"]) expect(groupLabels).not.toContain(gone);
    const hrefs = (group: string) => NAVIGATION.find((g) => g.label === group)!.items.map((i) => i.href);
    expect(hrefs("Emergency")).toEqual(expect.arrayContaining(["/ambulance", "/mortuary"]));
    expect(hrefs("Diagnostics")).toEqual(expect.arrayContaining(["/lab", "/radiology", "/bloodbank"]));
    expect(hrefs("Billing")).toEqual(expect.arrayContaining(["/insurance/claims", "/insurance/preauths"]));
    expect(hrefs("System")).toContain("/ai");
  });

  it("keeps all of pharmacy in one group, in three nested sections", () => {
    const groupLabels = NAVIGATION.map((g) => g.label);
    expect(groupLabels).not.toContain("Pharmacy stock");
    expect(groupLabels).not.toContain("Pharmacy buying");
    const pharmacy = NAVIGATION.find((g) => g.label === "Pharmacy")!.items;
    expect(pharmacy.filter((i) => !i.section).map((i) => i.label)).toEqual(["Pharmacy", "Pharmacy reports"]);
    expect([...new Set(pharmacy.flatMap((i) => (i.section ? [i.section] : [])))]).toEqual(["Selling", "Stock", "Buying"]);
    expect(pharmacy.find((i) => i.href === "/pharmacy/suppliers")?.section).toBe("Buying");
    expect(pharmacy.find((i) => i.href === "/pharmacy/dispense")?.section).toBe("Selling");
    expect(pharmacy).toHaveLength(25);
  });

  it("does not repeat actions the page itself offers as a button", () => {
    const all = NAVIGATION.flatMap((g) => g.items.map((i) => i.href));
    for (const href of ["/billing/new", "/lab/orders/new", "/radiology/orders/new", "/cssd/cycles", "/pharmacy/batches"]) expect(all).not.toContain(href);
    expect(all).toContain("/patients/new");
    expect(all).toContain("/appointments/new");
  });

  it("keeps groups short, labels on one line and no link twice in a group", () => {
    for (const group of NAVIGATION) {
      // A group with nested sections may be longer: its links are folded under the section headings.
      // Billing also holds insurance and approvals, so it may have one more.
      if (!group.items.some((i) => i.section)) expect(group.items.length).toBeLessThanOrEqual(group.label === "Billing" ? 11 : 10);
      expect(new Set(group.items.map((i) => i.href)).size).toBe(group.items.length);
      for (const item of group.items) expect(item.label.length).toBeLessThanOrEqual(17);
    }
  });
});

describe("sidebar order", () => {
  it("follows the patient journey for admin", () => {
    expect(labels(["admin"]).slice(0, 9)).toEqual([undefined, "Front desk", "Patients", "Emergency", "In-patient care", "Theatre and clinics", "Wards and beds", "Diagnostics", "Pharmacy"]);
    expect(labels(["admin"]).slice(-4)).toEqual(["Staff and access", "HR", "Hospital setup", "System"]);
  });
});
