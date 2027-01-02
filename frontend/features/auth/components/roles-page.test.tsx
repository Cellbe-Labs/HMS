import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { authApi } from "../api/auth-api";
import type { Role } from "../types";
import { RolesPage } from "./roles-page";

const nurse: Role = { id: "r1", version: 3, key: "nurse", name: "Nurse", description: null, isSystem: false, permissions: ["patients.read"], activeUserCount: 2 };
const catalog = [
  { key: "patients.read", module: "patients", description: "Search and view patient records" },
  { key: "billing.refunds.create", module: "billing", description: "Give refunds" },
];
const mine = ["roles.read", "roles.update", "patients.read", "billing.refunds.create"];

function setup() {
  vi.spyOn(authApi, "listRoles").mockResolvedValue([nurse]);
  vi.spyOn(authApi, "listPermissions").mockResolvedValue(catalog);
  vi.spyOn(authApi, "roleDefault").mockResolvedValue(["patients.read", "lab.orders.create"]);
  vi.spyOn(authApi, "me").mockResolvedValue({ user: { roles: [] } } as never);
}

describe("RolesPage", () => {
  it("asks before saving a sensitive permission, then saves", async () => {
    setup();
    const save = vi.spyOn(authApi, "updateRolePermissions").mockResolvedValue({ ...nurse, version: 4 });
    const actor = userEvent.setup();
    renderWithApp(<RolesPage />, { permissions: mine });
    await actor.click(await screen.findByRole("button", { name: /^Billing/ }));
    await actor.click(screen.getByLabelText(/Give refunds/));
    await actor.click(screen.getByRole("button", { name: "Save permissions" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(/move money or widen access/)).toBeInTheDocument();
    await actor.click(screen.getAllByRole("button", { name: "Save permissions" }).at(-1)!);
    expect(save).toHaveBeenCalledWith("r1", expect.arrayContaining(["billing.refunds.create"]), 3);
  });

  it("resets a built-in role to its default after confirming", async () => {
    setup();
    const reset = vi.spyOn(authApi, "resetRole").mockResolvedValue(nurse);
    const actor = userEvent.setup();
    renderWithApp(<RolesPage />, { permissions: mine });
    await actor.click(await screen.findByRole("button", { name: "Reset to default" }));
    await actor.click(screen.getByRole("button", { name: "Reset permissions" }));
    expect(reset).toHaveBeenCalledWith("r1", 3);
  });

  it("shows who changed the role", async () => {
    setup();
    vi.spyOn(authApi, "roleHistory").mockResolvedValue([{ id: "a1", occurredAt: "2026-12-01T04:00:00.000Z", userName: "Asha", action: "permissions_change", summary: "Changed permissions of Nurse", changes: null }]);
    const actor = userEvent.setup();
    renderWithApp(<RolesPage />, { permissions: mine });
    await actor.click(await screen.findByRole("button", { name: "History" }));
    expect(await screen.findByText("Asha")).toBeInTheDocument();
  });
});
