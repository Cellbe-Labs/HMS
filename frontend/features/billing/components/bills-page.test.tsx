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
