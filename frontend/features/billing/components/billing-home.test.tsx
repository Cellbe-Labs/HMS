import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { BillingHome } from "./billing-home";

const patient = { id: "p1", mrn: "MRN-1", fullName: "Ramesh Kumawat" };
const bill = { billNumber: null, status: "DRAFT" as const, source: "OPD" as const, running: false, createdAt: "2027-01-02T05:00:00Z" };

describe("BillingHome", () => {
  it("lists who has to pay, what for, and how much", async () => {
    vi.spyOn(billingApi, "toCollect").mockResolvedValue({
      data: [{ patient, dueMinor: 105000, bills: [{ ...bill, id: "b1", dueMinor: 70000, categories: ["CONSULTATION"] }, { ...bill, id: "b2", dueMinor: 35000, categories: ["LAB_TEST"] }] }],
      meta: { page: 1, pageSize: 20, total: 1 },
      summary: { dueMinor: 105000 },
    });
    renderWithApp(<BillingHome />, { permissions: ["billing.read"] });
    const list = await screen.findByRole("table", { name: "To collect" });
    expect(await within(list).findByText("Ramesh Kumawat")).toBeInTheDocument();
    expect(within(list).getByText("₹1,050.00")).toBeInTheDocument();
    expect(within(list).getByText("2 bills")).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Open bill 1" })).toHaveAttribute("href", "/billing/b1");
    // Without the rights, no new bill, collections or approvals.
    expect(screen.queryByRole("link", { name: /New bill/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Waiting for approval")).not.toBeInTheDocument();
  });

  it("says when there is nothing to collect", async () => {
    vi.spyOn(billingApi, "toCollect").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0 }, summary: { dueMinor: 0 } });
    renderWithApp(<BillingHome />, { permissions: ["billing.read"] });
    expect(await screen.findByText("Nothing to collect. Every bill is paid.")).toBeInTheDocument();
  });
});
