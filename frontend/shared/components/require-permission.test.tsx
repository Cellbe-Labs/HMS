import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { RequirePermission } from "./require-permission";

describe("RequirePermission", () => {
  it("shows the page to someone with the permission", () => {
    renderWithApp(<RequirePermission permission="users.read">secret</RequirePermission>, { permissions: ["users.read"] });
    expect(screen.getByText("secret")).toBeInTheDocument();
  });

  it("explains in plain words, without naming the permission", () => {
    renderWithApp(<RequirePermission permission="users.read">secret</RequirePermission>, { permissions: [] });
    expect(screen.getByText("Only an admin can open this page")).toBeInTheDocument();
    expect(screen.queryByText(/users\.read/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to home" })).toHaveAttribute("href", "/dashboard");
  });
});
