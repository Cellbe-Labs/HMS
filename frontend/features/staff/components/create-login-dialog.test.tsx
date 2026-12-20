import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { staffApi } from "../api/staff-api";
import type { StaffProfile } from "../types";
import { CreateLoginDialog } from "./create-login-dialog";

vi.mock("@/features/auth", async (actual) => ({
  ...(await actual<typeof import("@/features/auth")>()),
  useRoles: () => ({ data: [{ id: "role-1", key: "doctor", name: "Doctor" }] }),
}));

const staff = { id: "staff-1", version: 1, fullName: "Meera Iyer", staffType: "DOCTOR", email: "meera@example.in", user: null } as StaffProfile;

async function createLogin(permissions: string[]) {
  vi.spyOn(staffApi, "createAccount").mockResolvedValue({ ...staff, user: { id: "user-9" } } as StaffProfile);
  renderWithApp(<CreateLoginDialog staff={staff} open onClose={() => {}} />, { permissions });
  await userEvent.type(screen.getByLabelText(/Temporary password/), "welcome2026");
  await userEvent.click(screen.getByRole("button", { name: "Create login" }));
  await screen.findByText("Login created and linked");
}

describe("CreateLoginDialog", () => {
  it("links to the new login only for someone who can open user accounts", async () => {
    await createLogin(["staff.manage", "users.create", "users.read"]);
    expect(screen.getByRole("link", { name: "Open login account" })).toHaveAttribute("href", "/settings/users/user-9");
  });

  it("hides the link without users.read", async () => {
    await createLogin(["staff.manage", "users.create"]);
    expect(screen.queryByRole("link", { name: "Open login account" })).not.toBeInTheDocument();
  });
});
