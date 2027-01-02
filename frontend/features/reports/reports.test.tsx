import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { reportsApi } from "./api/reports-api";
import { BedOccupancyPage } from "./components/bed-occupancy-page";
import { DailySummaryPage } from "./components/daily-summary-page";
import { PendingDuesPage } from "./components/pending-dues-page";
import { ReportsIndexPage } from "./components/reports-index-page";
import { RevenuePage } from "./components/revenue-page";
import type { BedOccupancyReport, DailySummaryReport, PendingDuesPage as DuesPage, RevenueReport } from "./types";

const daily: DailySummaryReport = {
  date: "2026-11-12",
  opdVisits: 45,
  opdCompleted: 40,
  admissions: 12,
  discharges: 8,
  collections: {
    date: "2026-11-12",
    byMode: [{ mode: "UPI", receivedMinor: 350000, refundedMinor: 50000, netMinor: 300000, count: 7 }],
    receivedMinor: 350000,
    refundedMinor: 50000,
    netMinor: 300000,
  },
};

const revenue: RevenueReport = {
  from: "2026-11-01",
  to: "2026-11-12",
  billCount: 3,
  totalMinor: 150000,
  byDepartment: [{ id: "dep-1", name: "Cardiology", billCount: 2, totalMinor: 100000 }],
  byDoctor: [{ id: "doc-1", name: "Dr Meera Iyer", billCount: 3, totalMinor: 150000 }],
  byService: [{ serviceId: "svc-1", code: "CONS", name: "Consultation", category: "CONSULTATION", quantity: 3, totalMinor: 150000 }],
};

const beds: BedOccupancyReport = {
  at: "2026-11-12T05:00:00.000Z",
  totalBeds: 10,
  occupiedBeds: 7,
  freeBeds: 2,
  reservedBeds: 1,
  cleaningBeds: 0,
  occupancyPercent: 70,
  byWard: [{ wardId: "w-1", wardName: "General ward", totalBeds: 10, occupiedBeds: 7, freeBeds: 2, reservedBeds: 1, cleaningBeds: 0, occupancyPercent: 70 }],
};

const dues: DuesPage = {
  data: [{ billId: "bill-1", billNumber: "BILL-26-27-00001", patient: { id: "p-1", mrn: "MRN-000123", fullName: "Asha Rao" }, finalisedAt: "2026-10-01T05:00:00.000Z", totalMinor: 100000, paidMinor: 40000, dueMinor: 60000, daysOutstanding: 42 }],
  meta: { page: 1, pageSize: 25, total: 1 },
  summary: { billCount: 1, dueMinor: 60000 },
};

describe("ReportsIndexPage", () => {
  it("lists only the reports the role can open", () => {
    renderWithApp(<ReportsIndexPage />, { permissions: ["reports.read"] });
    expect(screen.getByRole("link", { name: /Daily summary/ })).toHaveAttribute("href", "/reports/daily-summary");
    expect(screen.queryByRole("link", { name: /Pending dues/ })).not.toBeInTheDocument();
  });
});

describe("DailySummaryPage", () => {
  it("shows the day's counts and money by mode, and exports that day", async () => {
    const get = vi.spyOn(reportsApi, "getDailySummary").mockResolvedValue(daily);
    const download = vi.spyOn(reportsApi, "downloadExcel").mockResolvedValue(undefined);
    renderWithApp(<DailySummaryPage />, { permissions: ["reports.read"] });
    const table = await screen.findByRole("table", { name: "Money collected by mode" });
    expect(await within(table).findByText("UPI")).toBeInTheDocument();
    expect(within(table).getAllByText("₹3,000.00").length).toBeGreaterThan(0);
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));

    await userEvent.setup().click(screen.getByRole("button", { name: "Export to Excel" }));
    expect(download).toHaveBeenCalledWith("daily-summary", { date: get.mock.calls[0]![0] });
  });
});

describe("RevenuePage", () => {
  it("asks for the range typed and shows revenue by department, doctor and service", async () => {
    const get = vi.spyOn(reportsApi, "getRevenue").mockResolvedValue(revenue);
    renderWithApp(<RevenuePage />, { permissions: ["reports.revenue"] });
    expect(await within(await screen.findByRole("table", { name: "Revenue by department" })).findByText("Cardiology")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Revenue by doctor" })).toHaveTextContent("Dr Meera Iyer");
    expect(screen.getByRole("table", { name: "Revenue by service" })).toHaveTextContent("Consultation");

    const user = userEvent.setup();
    const from = screen.getByLabelText("From");
    await user.clear(from);
    await user.type(from, "2026-10-01");
    await vi.waitFor(() => expect(get).toHaveBeenLastCalledWith(expect.objectContaining({ from: "2026-10-01" })));
  });
});

describe("BedOccupancyPage", () => {
  it("shows occupancy by ward with the figure in words", async () => {
    vi.spyOn(reportsApi, "getBedOccupancy").mockResolvedValue(beds);
    renderWithApp(<BedOccupancyPage />, { permissions: ["reports.read"] });
    const table = await screen.findByRole("table", { name: "Bed occupancy by ward" });
    expect(await within(table).findByText("General ward")).toBeInTheDocument();
    expect(within(table).getByText("70%")).toBeInTheDocument();
  });
});

describe("PendingDuesPage", () => {
  it("lists bills with money due, largest first, with the patient", async () => {
    const list = vi.spyOn(reportsApi, "listPendingDues").mockResolvedValue(dues);
    renderWithApp(<PendingDuesPage />, { permissions: ["reports.dues"] });
    const table = await screen.findByRole("table", { name: "Pending dues" });
    expect(await within(table).findByText("Asha Rao")).toBeInTheDocument();
    expect(within(table).getByText("42 days")).toBeInTheDocument();
    expect(screen.getByText(/due on 1 bill/)).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ sort: "-dueMinor", page: 1 }));
    // Without billing.read the bill number is plain text, not a link to a page that would refuse.
    expect(within(table).queryByRole("link", { name: "BILL-26-27-00001" })).not.toBeInTheDocument();
  });

  it("links the bill number when the role can open bills", async () => {
    vi.spyOn(reportsApi, "listPendingDues").mockResolvedValue(dues);
    renderWithApp(<PendingDuesPage />, { permissions: ["reports.dues", "billing.read"] });
    expect(await screen.findByRole("link", { name: "BILL-26-27-00001" })).toHaveAttribute("href", "/billing/bill-1");
  });
});

describe("New reports", () => {
  it("shows draft bills with how long each has been open", async () => {
    vi.spyOn(reportsApi, "listDraftBills").mockResolvedValue({
      data: [{ billId: "b1", patient: { id: "p-1", mrn: "MRN-000123", fullName: "Asha Rao" }, source: "MANUAL", note: null, totalMinor: 50000, createdAt: "2026-10-01T05:00:00.000Z", createdByName: "Ravi", daysOpen: 9 }],
      meta: { page: 1, pageSize: 25, total: 1 },
      summary: { billCount: 1, totalMinor: 50000 },
    });
    const { DraftBillsPage } = await import("./components/draft-bills-page");
    renderWithApp(<DraftBillsPage />, { permissions: ["reports.dues"] });
    const table = await screen.findByRole("table", { name: "Draft bills" });
    expect(await within(table).findByText("Asha Rao")).toBeInTheDocument();
    expect(within(table).getByText("9 days")).toBeInTheDocument();
  });

  it("shows collection by user", async () => {
    vi.spyOn(reportsApi, "getCollectionByUser").mockResolvedValue({
      from: "2026-11-01",
      to: "2026-11-12",
      receivedMinor: 90000,
      refundedMinor: 0,
      netMinor: 90000,
      byUser: [{ userId: "u1", userName: "Meena Desk", receivedMinor: 90000, refundedMinor: 0, netMinor: 90000, count: 3, byMode: [{ mode: "CASH", netMinor: 90000 }] }],
    });
    const { CollectionByUserPage } = await import("./components/collection-by-user-page");
    renderWithApp(<CollectionByUserPage />, { permissions: ["reports.revenue"] });
    expect(await screen.findByText("Meena Desk")).toBeInTheDocument();
  });
});
