import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { account, bill, payment } from "../test-fixtures";
import { BillDetailPage } from "./bill-detail-page";

const cashier = ["billing.read", "billing.bills.create", "billing.payments.record"];

function setup(b = bill(), permissions = cashier, acc = account()) {
  vi.spyOn(billingApi, "getBill").mockResolvedValue(b);
  vi.spyOn(billingApi, "getPatientAccount").mockResolvedValue(acc);
  renderWithApp(<BillDetailPage billId={b.id} />, { permissions });
  return userEvent.setup();
}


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

describe("BillDetailPage", () => {
  it("groups an inpatient bill by head with subtotals and shows who pays what", async () => {
    setup(ipdLines());
    expect(await screen.findByRole("heading", { name: "BILL-26-27-00001" })).toBeInTheDocument();
    const medicines = screen.getByRole("region", { name: "Medicines" });
    expect(within(medicines).getByText("Paracetamol 500 mg")).toBeInTheDocument();
    expect(within(medicines).queryByText("Normal saline 500 ml")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Injections and IV fluids" })).getByText("Normal saline 500 ml")).toBeInTheDocument();
    const heads = screen.getByRole("table", { name: "Charges by head" });
    expect(within(heads).getByText("Room charges").closest("tr")).toHaveTextContent("₹4,000.00");
    expect(within(heads).getByText("Bill total").closest("tr")).toHaveTextContent("₹4,710.00");
    expect(within(screen.getByLabelText("Who pays")).getByText("Payable by Star Health").nextSibling).toHaveTextContent("₹1,500.00");
    expect(within(screen.getByLabelText("Who pays")).getByText("From deposit").nextSibling).toHaveTextContent("₹3,000.00");
    expect(within(screen.getByLabelText("Who pays")).getByText("Payable by patient").nextSibling).toHaveTextContent("₹210.00");
  });

  it("keeps a plain list for an outpatient bill", async () => {
    setup();
    expect(await screen.findByRole("table", { name: "Services on the bill" })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Charges by head" })).not.toBeInTheDocument();
  });

  it("shows a final bill with its lines, what is due and its receipts", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "BILL-26-27-00001" })).toBeInTheDocument();
    expect(screen.getByText("₹536.00 due")).toBeInTheDocument();
    const lines = screen.getByRole("table", { name: "Services on the bill" });
    expect(within(lines).getByText("₹36.00 (18%)")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Receipts on this bill" })).getByText("RCPT-26-27-000001")).toBeInTheDocument();
    // A cashier cannot refund or cancel a final bill.
    expect(screen.queryByRole("button", { name: "Refund" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel bill" })).not.toBeInTheDocument();
    // No patients.read, so no link to a patient record that would refuse.
    expect(screen.queryByRole("link", { name: "Open patient record" })).not.toBeInTheDocument();
  });

  it("links to the patient record when the role can open it", async () => {
    setup(bill(), [...cashier, "patients.read"]);
    expect(await screen.findByRole("link", { name: "Open patient record" })).toBeInTheDocument();
  });

  it("takes a payment for the amount due, with a receipt", async () => {
    const user = setup();
    const record = vi.spyOn(billingApi, "recordPayment").mockResolvedValue(payment({ amountMinor: 53600, mode: "UPI", receiptNumber: "RCPT-26-27-000002" }));
    await user.click(await screen.findByRole("button", { name: "Take payment" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText(/Amount/)).toHaveValue("536.00");
    await user.selectOptions(within(dialog).getByLabelText(/Paid by/), "UPI");
    await user.type(within(dialog).getByLabelText("Reference (optional)"), "UPI-778899");
    await user.click(within(dialog).getByRole("button", { name: "Take payment" }));

    await vi.waitFor(() =>
      expect(record).toHaveBeenCalledWith(
        { patientId: "patient-1", billId: "bill-1", kind: "PAYMENT", mode: "UPI", amountMinor: 53600, reference: "UPI-778899", note: null },
        expect.any(String),
      ),
    );
  });

  it("will not take more than is due", async () => {
    const user = setup();
    const record = vi.spyOn(billingApi, "recordPayment");
    await user.click(await screen.findByRole("button", { name: "Take payment" }));
    const amount = within(screen.getByRole("dialog")).getByLabelText(/Amount/);
    await user.clear(amount);
    await user.type(amount, "600");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Take payment" }));
    expect(await screen.findByText("At most ₹536.00")).toBeInTheDocument();
    expect(record).not.toHaveBeenCalled();
  });

  it("offers paying from the deposit only when the patient has one", async () => {
    const user = setup(bill(), cashier, account({ depositBalanceMinor: 10000 }));
    await user.click(await screen.findByRole("button", { name: "Take payment" }));
    expect(within(screen.getByRole("dialog")).getByRole("option", { name: "From deposit (₹100.00)" })).toBeInTheDocument();
  });

  it("asks for approval before finalising a discounted draft", async () => {
    setup(bill({ status: "DRAFT", billNumber: null, discountMinor: 5000, discountReason: "Staff family", paidMinor: 0, dueMinor: 0, payments: [] }));
    expect(await screen.findByText("Discount needs approval")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finalise bill" })).toBeDisabled();
  });

  it("finalises a draft for someone who approves discounts", async () => {
    const draft = bill({ status: "DRAFT", billNumber: null, discountMinor: 5000, discountReason: "Staff family", paidMinor: 0, dueMinor: 0, payments: [] });
    const user = setup(draft, [...cashier, "billing.discount.approve"]);
    const finalise = vi.spyOn(billingApi, "finaliseBill").mockResolvedValue(bill());
    await user.click(await screen.findByRole("button", { name: "Finalise bill" }));
    expect(finalise).not.toHaveBeenCalled(); // asks first, with the patient and the total
    expect(within(screen.getByRole("dialog")).getByText(/Asha Rao/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm finalise" }));
    await vi.waitFor(() => expect(finalise).toHaveBeenCalledWith("bill-1", 3, expect.any(String)));
  });

  it("lets a discount approver without billing rights finalise a draft but not edit or cancel it", async () => {
    const draft = bill({ status: "DRAFT", billNumber: null, discountMinor: 5000, discountReason: "Staff family", paidMinor: 0, dueMinor: 0, payments: [] });
    const user = setup(draft, ["billing.read", "billing.discount.approve"]);
    const finalise = vi.spyOn(billingApi, "finaliseBill").mockResolvedValue(bill());
    await user.click(await screen.findByRole("button", { name: "Finalise bill" }));
    expect(finalise).not.toHaveBeenCalled(); // asks first, with the patient and the total
    expect(within(screen.getByRole("dialog")).getByText(/Asha Rao/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm finalise" }));
    await vi.waitFor(() => expect(finalise).toHaveBeenCalledWith("bill-1", 3, expect.any(String)));
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel bill" })).not.toBeInTheDocument();
  });

  it("will not finalise while changes on screen are not saved", async () => {
    const draft = bill({ status: "DRAFT", billNumber: null, discountMinor: 0, discountReason: null, paidMinor: 0, dueMinor: 0, payments: [] });
    const user = setup(draft, [...cashier, "billing.discount.approve"]);
    const finalise = vi.spyOn(billingApi, "finaliseBill");
    const finaliseButton = await screen.findByRole("button", { name: "Finalise bill" });
    expect(finaliseButton).toBeEnabled();

    // A discount typed but not saved: finalising now would lock the bill without it.
    await user.type(screen.getAllByLabelText(/Discount/)[0]!, "50");
    expect(finaliseButton).toBeDisabled();
    expect(screen.getByText("Save your changes before finalising.")).toBeInTheDocument();
    await user.click(finaliseButton);
    expect(finalise).not.toHaveBeenCalled();
  });

  it("shows where the bill came from, and leaves an inpatient running bill to discharge", async () => {
    const manager = [...cashier, "billing.discount.approve", "billing.bills.cancel"];
    setup(bill({ source: "IPD", status: "DRAFT", billNumber: null, paidMinor: 0, dueMinor: 0, payments: [] }), manager);
    expect(await screen.findByText("Inpatient stay")).toBeInTheDocument();
    expect(screen.getByText("Running bill of an inpatient stay")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finalise bill" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel bill" })).not.toBeInTheDocument();
  });

  it("lets a manager refund, and cancel only once nothing is paid", async () => {
    const manager = [...cashier, "billing.refunds.create", "billing.bills.cancel"];
    setup(bill(), manager);
    expect(await screen.findByRole("button", { name: "Refund" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel bill" })).not.toBeInTheDocument();
  });

  it("lets a discount approver write off a short insurance settlement", async () => {
    const short = ipdLines();
    const user = setup(short, ["billing.read", "billing.discount.approve"]);
    const writeOff = vi.spyOn(billingApi, "writeOffBalance").mockResolvedValue({
      id: "cn-1",
      creditNoteNumber: "CN-26-27-00001",
      bill: { id: short.id, billNumber: short.billNumber },
      patientId: short.patient.id,
      amountMinor: short.dueMinor,
      reason: "Balance written off: Insurer settled short",
      issuedAt: "2026-12-05T06:00:00Z",
    });
    await user.click(await screen.findByRole("button", { name: "Write off balance" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("₹1,710.00 is still unpaid");
    await user.click(within(dialog).getByRole("button", { name: "Write off balance" }));
    expect(await within(dialog).findByText("Say why the balance is written off")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Reason/), "Insurer settled short");
    await user.click(within(dialog).getByRole("button", { name: "Write off balance" }));
    expect(writeOff).toHaveBeenCalledWith(short.id, { reason: "Insurer settled short", version: short.version }, expect.any(String));
  });

  it("hides the write-off without the discount approval", async () => {
    setup(ipdLines(), ["billing.read", "billing.credit_notes.create"]);
    expect(await screen.findByRole("button", { name: "Issue credit note" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write off balance" })).not.toBeInTheDocument();
  });
});

describe("BillDetailPage titles and cancelling", () => {
  it("titles a cancelled draft as cancelled, not as a draft", async () => {
    setup(bill({ status: "CANCELLED", billNumber: null, cancelReason: "Wrong patient", cancelledAt: "2027-01-01T10:00:00Z" }));
    expect(await screen.findByRole("heading", { name: "Cancelled bill" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Draft bill" })).not.toBeInTheDocument();
  });

  it("titles an open draft as a draft bill", async () => {
    setup(bill({ status: "DRAFT", billNumber: null }));
    expect(await screen.findByRole("heading", { name: "Draft bill" })).toBeInTheDocument();
  });

  it("says Cancelling while the cancel is being saved, and sends the reason", async () => {
    const user = setup(bill({ status: "DRAFT", billNumber: null }));
    let finish: (v: unknown) => void = () => {};
    const cancel = vi.spyOn(billingApi, "cancelBill").mockReturnValue(new Promise((r) => (finish = r)) as never);
    await user.click(await screen.findByRole("button", { name: /Cancel bill/ }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Wrong patient");
    await user.click(within(dialog).getByRole("button", { name: "Cancel bill" }));
    expect(await within(dialog).findByRole("button", { name: "Cancelling…" })).toBeDisabled();
    expect(cancel).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ reason: "Wrong patient" }), expect.any(String));
    finish(bill({ status: "CANCELLED" }));
  });
});
