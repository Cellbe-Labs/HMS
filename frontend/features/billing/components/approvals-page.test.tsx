import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { ApprovalsPage } from "./approvals-page";

const patient = { id: "p-1", mrn: "MRN-1", fullName: "Asha Rao" };
const refund = { id: "r-1", status: "REQUESTED" as const, patient, billId: "b-1", billNumber: "BILL-1", mode: "CASH" as const, amountMinor: 5000, reason: "Overcharged", requestedBy: { id: "someone-else", name: "Meena" }, requestedAt: "2026-12-05T06:00:00Z", approvedBy: null, approvedAt: null, paymentId: null, version: 1 };
const discount = { id: "d-1", patient, subtotalMinor: 100000, discountMinor: 10000, totalMinor: 90000, discountReason: "Staff relative", requestedBy: { id: "x", name: "Meena" }, requestedAt: "2026-12-05T06:00:00Z", version: 1 };

describe("ApprovalsPage", () => {
  it("lists refund requests and discounted bills for someone who may approve both", async () => {
    vi.spyOn(billingApi, "getApprovals").mockResolvedValue({ refunds: [refund], discounts: [discount] });
    renderWithApp(<ApprovalsPage />, { permissions: ["billing.refunds.approve", "billing.discount.approve"] });
    expect(await screen.findByText("Overcharged")).toBeInTheDocument();
    expect(screen.getByText("Staff relative")).toBeInTheDocument();
  });

  it("shows only the queue the person may act on", async () => {
    vi.spyOn(billingApi, "getApprovals").mockResolvedValue({ refunds: [], discounts: [discount] });
    renderWithApp(<ApprovalsPage />, { permissions: ["billing.discount.approve"] });
    expect(await screen.findByText("Staff relative")).toBeInTheDocument();
    expect(screen.queryByText("Refund requests")).not.toBeInTheDocument();
  });

  it("will not let someone approve their own request", async () => {
    vi.spyOn(billingApi, "getApprovals").mockResolvedValue({ refunds: [{ ...refund, requestedBy: { id: "00000000-0000-4000-8000-000000000001", name: "Asha Rao" } }], discounts: [] });
    renderWithApp(<ApprovalsPage />, { permissions: ["billing.refunds.approve"] });
    expect(await screen.findByRole("button", { name: "Approve" })).toBeDisabled();
  });
});
