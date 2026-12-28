import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { authApi } from "../api/auth-api";
import type { User } from "../types";
import { UserDetailPage } from "./user-detail-page";

const user: User = {
  id: "user-2",
  version: 1,
  hospitalId: "h-1",
  branchId: "b-1",
  email: "ravi@example.in",
  fullName: "Ravi Kumar",
  phone: null,
  roles: [{ id: "role-1", key: "reception", name: "Reception", isSystem: false }],
  isActive: true,
  mustChangePassword: false,
  lastLoginAt: null,
  lockedUntil: null,
  failedLoginCount: 0,
  passwordChangedAt: null,
  temporaryPasswordExpiresAt: null,
  createdAt: "2026-12-01T04:00:00.000Z",
  updatedAt: "2026-12-01T04:00:00.000Z",
};

describe("UserDetailPage", () => {
  it("links to the roles page only for someone who can read roles", async () => {
    vi.spyOn(authApi, "getUser").mockResolvedValue(user);
    renderWithApp(<UserDetailPage userId="user-2" embedded />, { permissions: ["users.read", "roles.read"] });
    expect(await screen.findByRole("link", { name: "See what it can do" })).toHaveAttribute("href", "/settings/roles");
  });

  it("hides the roles link and the edit actions from a read-only viewer", async () => {
    vi.spyOn(authApi, "getUser").mockResolvedValue(user);
    renderWithApp(<UserDetailPage userId="user-2" embedded />, { permissions: ["users.read"] });
    expect(await screen.findByText("ravi@example.in")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See what it can do" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit|Lock|Unlock|Reset password|Deactivate/ })).not.toBeInTheDocument();
  });

  it("lets an admin lock an active account and unlock a locked account", async () => {
    const actor = userEvent.setup();
    const lockedUser: User = { ...user, lockedUntil: new Date(Date.now() + 60 * 60_000).toISOString() };
    vi.spyOn(authApi, "getUser").mockResolvedValueOnce(user).mockResolvedValueOnce(lockedUser);
    const lockSpy = vi.spyOn(authApi, "lockUser").mockResolvedValue(lockedUser);
    const unlockSpy = vi.spyOn(authApi, "unlockUser").mockResolvedValue(user);

    renderWithApp(<UserDetailPage userId="user-2" embedded />, { permissions: ["users.read", "users.update"] });
    await actor.click(await screen.findByRole("button", { name: "Lock" }));
    await actor.click(screen.getByRole("button", { name: "Lock account" }));
    expect(lockSpy).toHaveBeenCalledWith("user-2", undefined);

    await actor.click(await screen.findByRole("button", { name: "Unlock" }));
    expect(unlockSpy).toHaveBeenCalledWith("user-2");
  });
});
