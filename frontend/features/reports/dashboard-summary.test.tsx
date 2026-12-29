import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StaffCountStat } from "@/features/staff";
import { renderWithApp } from "@/shared/test/render";
import { reportsApi } from "./api/reports-api";

describe("dashboard summary", () => {
  it("feeds the stat card with one summary request", async () => {
    const spy = vi.spyOn(reportsApi, "getDashboardSummary").mockResolvedValue({ staff: { activeTotal: 17 } });
    renderWithApp(<StaffCountStat />, { permissions: ["staff.read", "staff.manage"] });
    expect(await screen.findByText("Active staff")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
