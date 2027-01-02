import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { labApi } from "../api/lab-api";
import { FIXTURE_LAB_PACKAGE } from "../test-fixtures";
import { PackagesMasterPage } from "./packages-master-page";

describe("PackagesMasterPage", () => {
  it("shows what a package includes to someone who can only read", async () => {
    vi.spyOn(labApi, "listPackages").mockResolvedValue({
      data: [FIXTURE_LAB_PACKAGE],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    } as never);
    renderWithApp(<PackagesMasterPage />, { permissions: ["lab.read"] });
    await userEvent.click(await screen.findByRole("button", { name: "Full Body Checkup" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Complete Blood Count")).toBeInTheDocument();
    expect(within(dialog).getByText("Liver Function Test")).toBeInTheDocument();
    expect(within(dialog).getByText("You save")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit package/i })).not.toBeInTheDocument();
  });
});
