import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { labApi } from "../api/lab-api";
import { FIXTURE_LAB_ORDER_SUMMARY } from "../test-fixtures";
import { LabWorklistPage } from "./lab-worklist-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/lab", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(labApi, "listOrders").mockResolvedValue({ data: [{ ...FIXTURE_LAB_ORDER_SUMMARY, status: "VERIFIED" }], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } } as never);
});

describe("LabWorklistPage", () => {
  it("shows the front desk an order-status view without barcode or technician actions", async () => {
    renderWithApp(<LabWorklistPage />, { permissions: ["lab.read", "lab.orders.create"] });
    expect(await screen.findByRole("heading", { name: "Lab order status" })).toBeInTheDocument();
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Enter results" })).not.toBeInTheDocument();
  });

  it("keeps the technician screen for someone who collects samples", async () => {
    renderWithApp(<LabWorklistPage />, { permissions: ["lab.read", "lab.samples.collect"] });
    expect(await screen.findByRole("heading", { name: "Lab worklist" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toBeInTheDocument();
  });
});
