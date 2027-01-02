import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { StaffShell } from "./staff-shell";

let pathname = "/dashboard";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));

const permissions = ["frontdesk.enquiry.read", "patients.read", "lab.read", "beds.read", "appointments.read", "pharmacy.read", "pharmacy.dispense"];

function renderShell(roleKeys: string[] = []) {
  return renderWithApp(<StaffShell userMenu={null}>page</StaffShell>, { permissions, roleKeys });
}

function nav() {
  return screen.getAllByRole("navigation", { name: "Main" })[0];
}

describe("StaffShell sidebar", () => {
  beforeEach(() => {
    pathname = "/dashboard";
  });

  it("searches the menu by label, opens the matching group, and Escape restores", async () => {
    const user = userEvent.setup();
    renderShell();
    const box = within(nav()).getByRole("searchbox", { name: "Search menu" });
    await user.type(box, "worklist");
    expect(within(nav()).getByRole("link", { name: "Lab worklist" })).toBeInTheDocument();
    expect(within(nav()).queryByRole("link", { name: "Bed board" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(box).toHaveValue("");
    expect(within(nav()).queryByRole("link", { name: "Lab worklist" })).not.toBeInTheDocument();
  });

  it("opens one group at a time: opening a group closes the one that was open", async () => {
    const user = userEvent.setup();
    renderShell();
    const lab = within(nav()).getByRole("button", { name: "Diagnostics" });
    const beds = within(nav()).getByRole("button", { name: "Wards and beds" });
    // Clear whatever an earlier test left open.
    if (lab.getAttribute("aria-expanded") === "true") await user.click(lab);
    if (beds.getAttribute("aria-expanded") === "true") await user.click(beds);
    expect(within(nav()).queryByRole("link", { name: "Lab worklist" })).not.toBeInTheDocument();

    await user.click(lab);
    expect(lab).toHaveAttribute("aria-expanded", "true");
    expect(within(nav()).getByRole("link", { name: "Lab worklist" })).toBeInTheDocument();

    await user.click(beds);
    expect(beds).toHaveAttribute("aria-expanded", "true");
    expect(lab).toHaveAttribute("aria-expanded", "false");
    expect(within(nav()).getByRole("link", { name: "Bed board" })).toBeInTheDocument();
    expect(within(nav()).queryByRole("link", { name: "Lab worklist" })).not.toBeInTheDocument();

    await user.click(beds);
    expect(beds).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the group of the page you are on", () => {
    pathname = "/lab";
    renderShell();
    expect(within(nav()).getByRole("button", { name: "Diagnostics" })).toHaveAttribute("aria-expanded", "true");
    expect(within(nav()).getByRole("link", { name: "Lab worklist" })).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("button", { name: "Wards and beds" })).toHaveAttribute("aria-expanded", "false");
  });

  it("shows pharmacy as one group with Selling, Stock and Buying folded inside it", async () => {
    const user = userEvent.setup();
    pathname = "/pharmacy";
    renderShell();
    const headings = within(nav()).getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings.filter((h) => h?.startsWith("Pharmacy"))).toEqual(["Pharmacy"]);
    const selling = within(nav()).getByRole("button", { name: /^Selling/ });
    expect(selling).toHaveAttribute("aria-expanded", "false");
    expect(within(nav()).queryByRole("link", { name: "Dispense" })).not.toBeInTheDocument();
    await user.click(selling);
    expect(within(nav()).getByRole("link", { name: "Dispense" })).toBeInTheDocument();
  });

  it("opens the section of the pharmacy page you are on", () => {
    pathname = "/pharmacy/dispense";
    renderShell();
    expect(within(nav()).getByRole("button", { name: /^Selling/ })).toHaveAttribute("aria-expanded", "true");
    expect(within(nav()).getByRole("link", { name: "Dispense" })).toHaveAttribute("aria-current", "page");
  });

  it("has no collapse-all or expand-all button, and Home is always shown", () => {
    renderShell();
    expect(within(nav()).queryByRole("button", { name: /collapse all|expand all/i })).not.toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: "Home" })).toBeInTheDocument();
  });

  it("shows a front desk user's Front desk group first after Home, open on Home", () => {
    renderShell(["front_desk"]);
    const groups = within(nav()).getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(groups[0]).toBe("Front desk");
    expect(groups[1]).toBe("Patients");
    expect(within(nav()).getByRole("button", { name: "Front desk" })).toHaveAttribute("aria-expanded", "true");
    expect(within(nav()).getByRole("link", { name: "Desk home" })).toBeInTheDocument();
  });
});

describe("StaffShell sidebar access", () => {
  it("hides the hospital profile and empty groups from a role without access", () => {
    renderShell();
    expect(within(nav()).queryByRole("link", { name: "Hospital profile" })).not.toBeInTheDocument();
    expect(within(nav()).queryByText("Hospital setup")).not.toBeInTheDocument();
    expect(within(nav()).queryByText("Quality")).not.toBeInTheDocument();
  });
});
