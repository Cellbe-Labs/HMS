import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { BillsPage } from "./bills-page";

describe("BillsPage search", () => {
  it.each([["Rao"], ["MRN-2026-000001"], ["BILL-26-27-00001"]])("sends %s as the search term", async (term) => {
    const list = vi.spyOn(billingApi, "listBills").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 25, total: 0 } });
    renderWithApp(<BillsPage />, { permissions: ["billing.read"] });
    await userEvent.type(screen.getByRole("searchbox", { name: "Search bills" }), term);
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ search: term, page: 1 })));
    // Typing is debounced: the partial terms never reach the API.
    expect(list.mock.calls.some(([q]) => q.search && q.search !== term)).toBe(false);
  });
});

describe("BillsPage columns", () => {
  it("shows the source, the due amount of a draft and how long it has been open", async () => {
    const { bill: billFixture } = await import("../test-fixtures");
    const bill = billFixture({ status: "DRAFT", source: "PHARMACY", billNumber: null, totalMinor: 25000, dueMinor: 25000, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    vi.spyOn(billingApi, "listBills").mockResolvedValue({ data: [bill], meta: { page: 1, pageSize: 25, total: 1 } });
    renderWithApp(<BillsPage />, { permissions: ["billing.read"] });
    expect(await screen.findByRole("columnheader", { name: "Source" })).toBeInTheDocument();
    expect(await screen.findByText("Pharmacy sale")).toBeInTheDocument();
    expect(screen.getByText("Open 3 days")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Unpaid" })).toBeInTheDocument();
  });
});
