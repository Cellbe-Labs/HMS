import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { payment } from "../test-fixtures";
import { ReceiptsPage } from "./receipts-page";

const page = { data: [payment()], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } };
const day = { date: "2026-10-30", byMode: [{ mode: "CASH" as const, receivedMinor: 20000, refundedMinor: 0, netMinor: 20000, count: 1 }], receivedMinor: 20000, refundedMinor: 0, netMinor: 20000 };

describe("ReceiptsPage", () => {
  it("shows a counter its receipts but not the hospital's collection", async () => {
    vi.spyOn(billingApi, "listPayments").mockResolvedValue(page);
    const collections = vi.spyOn(billingApi, "getCollections").mockResolvedValue(day);
    renderWithApp(<ReceiptsPage />, { permissions: ["billing.read", "billing.payments.record"] });
    expect(await screen.findByText("RCPT-26-27-000001")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Collection" })).not.toBeInTheDocument();
    expect(screen.queryByText(/day's collection/)).not.toBeInTheDocument();
    expect(collections).not.toHaveBeenCalled();
  });

  it.each([["reports.read"], ["accounts.post"]])("shows the day's collection with %s", async (permission) => {
    vi.spyOn(billingApi, "listPayments").mockResolvedValue(page);
    vi.spyOn(billingApi, "getCollections").mockResolvedValue(day);
    renderWithApp(<ReceiptsPage />, { permissions: ["billing.read", permission] });
    expect(await screen.findByRole("heading", { name: "Collection" })).toBeInTheDocument();
    expect(await screen.findByText("Total money")).toBeInTheDocument();
  });
});
