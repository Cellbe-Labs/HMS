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

describe("home today cards and backup banner", () => {
  it("shows today's cards only for numbers present and warns when no backup is recorded", async () => {
    vi.spyOn(reportsApi, "getDashboardSummary").mockResolvedValue({ today: { visits: 7 }, unpaidBills: { count: 3, dueMinor: 120000 }, backup: { lastSuccessfulAt: null, stale: true } });
    const { TodayStats, BackupWarning } = await import("./components/today-stats");
    renderWithApp(
      <>
        <TodayStats />
        <BackupWarning />
      </>,
      { permissions: ["sysadmin.read"] },
    );
    expect(await screen.findByText("Visits today")).toBeInTheDocument();
    expect(screen.getByText("Unpaid bills")).toBeInTheDocument();
    expect(screen.queryByText("Admissions today")).not.toBeInTheDocument();
    expect(screen.getByText("No backup recorded")).toBeInTheDocument();
  });
});
