import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { radiologyApi } from "../api/radiology-api";
import { radiologyOrder } from "../test-fixtures";
import { RadiologyWorklistPage } from "./radiology-worklist-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/radiology", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(radiologyApi, "listOrders").mockResolvedValue({ data: [{ ...radiologyOrder(), status: "VERIFIED", viewerUrl: "https://pacs.example/1" }], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } } as never);
});

describe("RadiologyWorklistPage", () => {
  it("shows the front desk an order-status view with no image links", async () => {
    renderWithApp(<RadiologyWorklistPage />, { permissions: ["radiology.read"] });
    expect(await screen.findByRole("heading", { name: "Imaging order status" })).toBeInTheDocument();
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open images/ })).not.toBeInTheDocument();
  });

  it("keeps the worklist for someone who writes reports", async () => {
    renderWithApp(<RadiologyWorklistPage />, { permissions: ["radiology.read", "radiology.reports.write"] });
    expect(await screen.findByRole("heading", { name: "Radiology worklist" })).toBeInTheDocument();
  });
});
