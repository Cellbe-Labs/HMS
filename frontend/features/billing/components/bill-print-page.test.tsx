import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { bill, payment } from "../test-fixtures";
import { BillPrintPage } from "./bill-print-page";
import { ReceiptPrintPage } from "./receipt-print-page";

const hospital = {
  id: "h1",
  name: "City Hospital",
  legalName: null,
  logoUrl: "/api/v1/public/hospital/logo/0193f7c2-6a1e-7b3d-9c4f-2e8a5d1b7c90.png",
  addressLine1: "1 MG Road",
  addressLine2: null,
  city: "Pune",
  state: "Maharashtra",
  postalCode: "411001",
  phone: "9876543210",
  email: null,
  website: null,
  taxNumber: "27AAAAA0000A1Z5",
  registrationNumber: "MH-REG-123",
};
vi.mock("@/features/settings", () => ({ useHospital: () => ({ isPending: false, isError: false, data: hospital }) }));


const ipdLines = () =>
  bill({
    source: "IPD",
    status: "FINAL",
    subtotalMinor: 470000,
    taxMinor: 1000,
    totalMinor: 471000,
    paidMinor: 300000,
    dueMinor: 171000,
    patientDueMinor: 21000,
    payer: { kind: "INSURANCE", name: "Star Health", corporateId: null, shareMinor: 150000 },
    items: [
      { id: "l1", serviceId: null, code: "ROOM-GENERAL", name: "Room charge, General bed G-01", category: "ROOM", quantity: 4, unitPriceMinor: 100000, discountMinor: 0, taxName: null, taxRateBasisPoints: 0, taxMinor: 0, totalMinor: 400000 },
      { id: "l2", serviceId: null, code: "PCM", name: "Paracetamol 500 mg", category: "PHARMACY", quantity: 10, unitPriceMinor: 2000, discountMinor: 0, taxName: null, taxRateBasisPoints: 0, taxMinor: 0, totalMinor: 20000 },
      { id: "l3", serviceId: null, code: "NS500", name: "Normal saline 500 ml", category: "INJECTION_IV", quantity: 2, unitPriceMinor: 5000, discountMinor: 0, taxName: "GST 10%", taxRateBasisPoints: 1000, taxMinor: 1000, totalMinor: 11000 },
      { id: "l4", serviceId: null, code: "VISIT", name: "Doctor visit", category: "DOCTOR_VISIT", quantity: 4, unitPriceMinor: 10000, discountMinor: 0, taxName: null, taxRateBasisPoints: 0, taxMinor: 0, totalMinor: 40000 },
    ],
    heads: [
      { head: "ROOM", label: "Room charges", itemCount: 1, grossMinor: 400000, discountMinor: 0, taxMinor: 0, totalMinor: 400000 },
      { head: "DOCTOR", label: "Doctor visits and consultation", itemCount: 1, grossMinor: 40000, discountMinor: 0, taxMinor: 0, totalMinor: 40000 },
      { head: "PHARMACY", label: "Medicines", itemCount: 1, grossMinor: 20000, discountMinor: 0, taxMinor: 0, totalMinor: 20000 },
      { head: "INJECTION_IV", label: "Injections and IV fluids", itemCount: 1, grossMinor: 10000, discountMinor: 0, taxMinor: 1000, totalMinor: 11000 },
    ],
    payable: { totalMinor: 471000, payerShareMinor: 150000, creditedMinor: 0, patientShareMinor: 321000, depositAppliedMinor: 300000, otherPaidMinor: 0, patientPayableMinor: 21000 },
  });

describe("BillPrintPage", () => {
  it("prints an inpatient bill under each head with subtotals and the head-wise summary", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(ipdLines());
    renderWithApp(<BillPrintPage billId="bill-1" />, { permissions: ["billing.read"] });
    const lines = await screen.findByRole("table", { name: "Services billed" });
    expect(within(lines).getByRole("columnheader", { name: "Injections and IV fluids" })).toBeInTheDocument();
    expect(within(lines).getByText("Subtotal, room charges").closest("tr")).toHaveTextContent("₹4,000.00");
    const summary = screen.getByRole("table", { name: "Summary by head" });
    expect(within(summary).getByText("Payable by Star Health").closest("tr")).toHaveTextContent("₹1,500.00");
    expect(within(summary).getByText("Deposit used").closest("tr")).toHaveTextContent("₹3,000.00");
    expect(within(summary).getByText("Payable by patient").closest("tr")).toHaveTextContent("₹210.00");
  });

  it("prints the interim bill with deposit held, balance after deposit, patient details and a printed-on date", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue({ ...ipdLines(), status: "DRAFT", billNumber: null, depositHeldMinor: 10000 });
    renderWithApp(<BillPrintPage billId="bill-1" />, { permissions: ["billing.read"] });
    const summary = await screen.findByRole("table", { name: "Summary by head" });
    expect(within(summary).getByText("Deposit held").closest("tr")).toHaveTextContent("₹100.00");
    expect(within(summary).getByText("Balance after deposit").closest("tr")).toHaveTextContent("₹110.00");
    expect(within(summary).queryByText("Deposit used")).not.toBeInTheDocument();
    expect(screen.getByText("Printed on")).toBeInTheDocument();
    expect(screen.getByText("12 Lake Road, Pune")).toBeInTheDocument();
    expect(screen.getByText("98765 43210")).toBeInTheDocument();
    expect(screen.getByText(/Female/)).toBeInTheDocument();
  });

  it("prints the hospital header, the lines with taxable value and the GST summary split into CGST and SGST", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(bill());
    const { container } = renderWithApp(<BillPrintPage billId="bill-1" />, { permissions: ["billing.read"] });

    expect(await screen.findByRole("heading", { name: "City Hospital" })).toBeInTheDocument();
    expect(screen.getByText("GSTIN: 27AAAAA0000A1Z5")).toBeInTheDocument();
    expect(screen.getByText("Reg: MH-REG-123")).toBeInTheDocument();
    expect(container.querySelector("img")).toHaveAttribute("src", hospital.logoUrl);
    expect(screen.getAllByText("Tax invoice").length).toBeGreaterThan(0);

    const lines = screen.getByRole("table", { name: "Services billed" });
    const dressing = within(lines).getByRole("row", { name: /Dressing/ });
    expect(within(dressing).getByText("18%")).toBeInTheDocument();
    expect(within(dressing).getAllByText("₹200.00").length).toBe(2); // rate and taxable value
    expect(within(dressing).getByText("₹36.00")).toBeInTheDocument();
    expect(within(dressing).getByText("999312")).toBeInTheDocument(); // HSN/SAC

    const gst = screen.getByRole("table", { name: "GST summary" });
    const eighteen = within(gst).getByRole("row", { name: /^18%/ });
    expect(within(eighteen).getAllByText("₹18.00")).toHaveLength(2);
    expect(within(eighteen).getAllByText(/@ 9%/)).toHaveLength(2);
    const nil = within(gst).getByRole("row", { name: /^Nil/ });
    expect(within(nil).getByText("₹500.00")).toBeInTheDocument();
    const total = within(gst).getByRole("row", { name: /^Total/ });
    expect(within(total).getByText("₹700.00")).toBeInTheDocument();
    expect(within(total).getByText("₹36.00")).toBeInTheDocument();

    const totals = screen.getByLabelText("Bill totals");
    expect(within(totals).getByText("₹736.00")).toBeInTheDocument();
    expect(within(totals).getByText("₹536.00")).toBeInTheDocument(); // balance due
    expect(screen.getByText("Rupees Seven Hundred Thirty Six only")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Receipts" })).getByText("RCPT-26-27-000001")).toBeInTheDocument();
  });

  it("does not print a draft bill", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(bill({ status: "DRAFT", billNumber: null }));
    renderWithApp(<BillPrintPage billId="bill-1" />, { permissions: ["billing.read"] });
    expect(await screen.findByText("Draft bills are not printed")).toBeInTheDocument();
  });

  it("prints a running inpatient bill as an interim bill, not a tax invoice", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(bill({ source: "IPD", status: "DRAFT", billNumber: null }));
    renderWithApp(<BillPrintPage billId="bill-1" />, { permissions: ["billing.read"] });
    expect((await screen.findAllByText("Interim bill")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Not final: charges so far/)).toBeInTheDocument();
    expect(screen.getByText("Not numbered yet")).toBeInTheDocument();
    expect(screen.queryByText("Tax invoice")).not.toBeInTheDocument();
  });

  it("calls a bill with no tax a bill of supply", async () => {
    const b = bill();
    vi.spyOn(billingApi, "getBill").mockResolvedValue(bill({ items: [b.items[0]!], taxMinor: 0, subtotalMinor: 50000, totalMinor: 50000 }));
    renderWithApp(<BillPrintPage billId="bill-1" />, { permissions: ["billing.read"] });
    expect((await screen.findAllByText("Bill of supply")).length).toBeGreaterThan(0);
  });
});

describe("ReceiptPrintPage", () => {
  it("prints the receipt with the amount in figures and words", async () => {
    vi.spyOn(billingApi, "getPayment").mockResolvedValue(payment({ mode: "UPI", reference: "UPI-778899" }));
    renderWithApp(<ReceiptPrintPage paymentId="pay-1" />, { permissions: ["billing.read"] });
    expect((await screen.findAllByText("Payment receipt")).length).toBeGreaterThan(0);
    expect(screen.getByText("RCPT-26-27-000001")).toBeInTheDocument();
    expect(screen.getByText("BILL-26-27-00001")).toBeInTheDocument();
    expect(screen.getByLabelText("Amount")).toHaveTextContent("₹200.00");
    expect(screen.getByText("Rupees Two Hundred only")).toBeInTheDocument();
    expect(screen.getByText("UPI · UPI-778899")).toBeInTheDocument();
  });

  it("shows the balance still due after this payment", async () => {
    vi.spyOn(billingApi, "getPayment").mockResolvedValue(payment({ billDueAfterMinor: 53600 }));
    renderWithApp(<ReceiptPrintPage paymentId="pay-1" />, { permissions: ["billing.read"] });
    expect(await screen.findByText("Balance due")).toBeInTheDocument();
    expect(screen.getByText("₹536.00")).toBeInTheDocument();
  });
});
