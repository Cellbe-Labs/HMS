import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { pharmacyApi } from "./api/pharmacy-api";
import { DispenseFormDialog } from "./components/dispense-form-dialog";
import { SaleDetailPage } from "./components/sale-detail-page";
import { settleCreditSchema, settleCreditToBody } from "./schemas/pharmacy-schemas";
import { mockBatchSummary, mockCetirizine, mockMedicineDetail, mockPrescriptionDetail, mockSaleDetail } from "./test-fixtures";
import { pricingApi } from "./api/pricing-api";
import { mockPriceList } from "./test-fixtures";
import { stockControlApi } from "./api/stock-control-api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/settings", () => ({ useHospital: () => ({ isPending: false, isError: false, data: { name: "Test Hospital", state: "Karnataka" } }) }));

const dispenser = ["pharmacy.read", "pharmacy.dispense", "pharmacy.returns.create"];
const detailsById = { "med-1": mockMedicineDetail, "med-2": mockCetirizine } as const;

const creditSale = {
  ...mockSaleDetail,
  patientId: null,
  patientName: "Walk-in customer",
  billId: null,
  billNumber: null,
  credit: { clientName: "Acme Ltd", dueDate: "2027-02-01", reference: "PO-9", paidMinor: 0, outstandingMinor: 13125 },
};

describe("settleCreditSchema", () => {
  it("takes an amount up to what is outstanding", () => {
    const schema = settleCreditSchema(10_000);
    expect(schema.safeParse({ amount: "100", mode: "UPI", reference: "" }).success).toBe(true);
    expect(schema.safeParse({ amount: "100.01", mode: "UPI", reference: "" }).success).toBe(false);
    expect(schema.safeParse({ amount: "", mode: "UPI", reference: "" }).success).toBe(false);
    expect(schema.safeParse({ amount: "abc", mode: "UPI", reference: "" }).success).toBe(false);
  });

  it("sends the payment in paise with the version", () => {
    const values = settleCreditSchema(10_000).parse({ amount: "40.50", mode: "UPI", reference: "T1" });
    expect(settleCreditToBody(values, 3)).toEqual({ version: 3, payments: [{ mode: "UPI", amountMinor: 4050, reference: "T1" }] });
  });
});

describe("SaleDetailPage on account", () => {
  it("shows the client, what is outstanding and takes a part payment", async () => {
    vi.spyOn(pharmacyApi, "getSale").mockResolvedValue(creditSale);
    const settle = vi.spyOn(pharmacyApi, "settleCredit").mockResolvedValue({ ...creditSale, credit: { ...creditSale.credit, paidMinor: 5000, outstandingMinor: 8125 } });
    const user = userEvent.setup();
    renderWithApp(<SaleDetailPage saleId="sale-1" />, { permissions: dispenser });

    expect(await screen.findByText(/On account to Acme Ltd: ₹131.25 still to receive/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Receive payment" }));
    const dialog = await screen.findByRole("dialog");
    const amount = within(dialog).getByLabelText(/Amount/);
    await user.clear(amount);
    await user.type(amount, "50");
    await user.click(within(dialog).getByRole("button", { name: "Record payment" }));
    await vi.waitFor(() => expect(settle).toHaveBeenCalledWith("sale-1", { version: 1, payments: [{ mode: "CASH", amountMinor: 5000, reference: null }] }));
  });

  it("refuses more than is outstanding", async () => {
    vi.spyOn(pharmacyApi, "getSale").mockResolvedValue(creditSale);
    const settle = vi.spyOn(pharmacyApi, "settleCredit");
    const user = userEvent.setup();
    renderWithApp(<SaleDetailPage saleId="sale-1" />, { permissions: dispenser });
    await user.click(await screen.findByRole("button", { name: "Receive payment" }));
    const dialog = await screen.findByRole("dialog");
    const amount = within(dialog).getByLabelText(/Amount/);
    await user.clear(amount);
    await user.type(amount, "500");
    await user.click(within(dialog).getByRole("button", { name: "Record payment" }));
    expect(await within(dialog).findByText(/Enter at most/)).toBeInTheDocument();
    expect(settle).not.toHaveBeenCalled();
  });

  it("offers no receive button once it is paid", async () => {
    vi.spyOn(pharmacyApi, "getSale").mockResolvedValue({ ...creditSale, credit: { ...creditSale.credit, paidMinor: 13125, outstandingMinor: 0 } });
    renderWithApp(<SaleDetailPage saleId="sale-1" />, { permissions: dispenser });
    await screen.findByRole("table", { name: "Medicines sold" });
    expect(screen.queryByRole("button", { name: "Receive payment" })).not.toBeInTheDocument();
  });
});

describe("DispenseFormDialog refill, hold and insurer", () => {
  const lastSale = { id: "sale-0", saleNumber: "PHS-0", lines: [{ prescriptionItemId: "item-1", medicineId: "med-1", quantity: 3 }] };

  function setup(extra: { refill?: boolean; stores?: boolean } = {}) {
    vi.spyOn(pharmacyApi, "listMedicines").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 25, total: 0 } });
    vi.spyOn(pharmacyApi, "getMedicine").mockImplementation(async (id) => detailsById[id as keyof typeof detailsById]);
    vi.spyOn(pharmacyApi, "getPrescription").mockResolvedValue({ ...mockPrescriptionDetail, lastSale });
    vi.spyOn(pharmacyApi, "listHeldSales").mockResolvedValue([]);
    vi.spyOn(pharmacyApi, "listBatches").mockResolvedValue({ data: [mockBatchSummary], meta: { page: 1, pageSize: 25, total: 1 } });
    vi.spyOn(stockControlApi, "listStores").mockResolvedValue(
      extra.stores
        ? [
            { id: null, code: "MAIN", name: "Main store", kind: "MAIN", isActive: true, version: 1, batchCount: 1, unitCount: 1, costValueMinor: 0 },
            { id: "store-2", code: "OPD", name: "OPD counter", kind: "OPD_COUNTER", isActive: true, version: 1, batchCount: 0, unitCount: 0, costValueMinor: 0 },
          ]
        : [],
    );
    renderWithApp(<DispenseFormDialog visitId="visit-1" refill={extra.refill} onClose={vi.fn()} />, { permissions: dispenser });
    return userEvent.setup();
  }

  it("fills in the last dispense as a refill and sends where it came from", async () => {
    const user = setup({ refill: true });
    const dispense = vi.spyOn(pharmacyApi, "dispense").mockResolvedValue(mockSaleDetail);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Filled in from PHS-0/)).toBeInTheDocument();
    // Only the line the last dispense gave is ticked, in the quantity given.
    expect(await within(dialog).findByLabelText("Dispense Paracetamol 500mg")).toBeChecked();
    expect(within(dialog).getByLabelText("Dispense Cetirizine 10mg")).not.toBeChecked();
    expect(within(dialog).getByLabelText(/^Quantity/)).toHaveValue("3");
    await user.click(within(dialog).getByRole("button", { name: "Dispense medicines" }));
    await vi.waitFor(() => expect(dispense).toHaveBeenCalledWith(expect.objectContaining({ refillOfSaleId: "sale-0", items: [expect.objectContaining({ prescriptionItemId: "item-1", quantity: 3 })] }), expect.any(String)));
  });

  it("is not a refill when opened as a normal dispense", async () => {
    setup();
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByLabelText("Dispense Paracetamol 500mg");
    expect(within(dialog).queryByText(/Filled in from/)).not.toBeInTheDocument();
  });

  it("bills the insurer when the box is ticked", async () => {
    const user = setup();
    const dispense = vi.spyOn(pharmacyApi, "dispense").mockResolvedValue(mockSaleDetail);
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByLabelText("Dispense Cetirizine 10mg"));
    await user.click(await within(dialog).findByLabelText(/Bill the patient's insurer/));
    await user.click(within(dialog).getByRole("button", { name: "Dispense medicines" }));
    await vi.waitFor(() => expect(dispense).toHaveBeenCalledWith(expect.objectContaining({ payer: {} }), expect.any(String)));
  });

  it("asks for a reason when a line sells below the margin floor, then resends with it", async () => {
    const user = setup();
    const dispense = vi
      .spyOn(pharmacyApi, "dispense")
      .mockRejectedValueOnce(new ApiError(409, { code: "MARGIN_BELOW_FLOOR", message: "Below margin", details: { marginWarnings: [{ medicine: "Paracetamol 500mg", marginPercent: 2 }] } }))
      .mockResolvedValueOnce(mockSaleDetail);
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByLabelText("Dispense Cetirizine 10mg"));
    await user.click(within(dialog).getByRole("button", { name: "Dispense medicines" }));
    expect(await within(dialog).findByText(/Paracetamol 500mg \(2% margin\)/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Dispense medicines" }));
    expect(await within(dialog).findByText("Give the reason to sell below the margin floor")).toBeInTheDocument();
    expect(dispense).toHaveBeenCalledTimes(1);
    await user.type(within(dialog).getByLabelText(/Why sell below the margin floor/), "Expiring stock");
    await user.click(within(dialog).getByRole("button", { name: "Dispense medicines" }));
    await vi.waitFor(() => expect(dispense).toHaveBeenCalledTimes(2));
    expect(dispense.mock.calls[1]![0]).toMatchObject({ marginOverrideReason: "Expiring stock" });
  });

  it("sends the chosen price list", async () => {
    const user = setup();
    vi.spyOn(pricingApi, "listPriceLists").mockResolvedValue({ data: [mockPriceList], meta: { page: 1, pageSize: 25, total: 1 } });
    const dispense = vi.spyOn(pharmacyApi, "dispense").mockResolvedValue(mockSaleDetail);
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByLabelText("Dispense Cetirizine 10mg"));
    await user.click(within(dialog).getByRole("combobox", { name: /Price list/ }));
    await user.click(await screen.findByRole("option", { name: /Staff rate/ }));
    await user.click(within(dialog).getByRole("button", { name: "Dispense medicines" }));
    await vi.waitFor(() => expect(dispense).toHaveBeenCalledWith(expect.objectContaining({ priceListId: "pl-1" }), expect.any(String)));
  });

  it("holds the dispense for later", async () => {
    const user = setup();
    const hold = vi.spyOn(pharmacyApi, "holdSale").mockResolvedValue({ id: "h-1", label: "x", expiresAt: "2027-01-01T00:00:00Z", createdAt: "2027-01-01T00:00:00Z", draft: { items: [] } });
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByLabelText("Dispense Paracetamol 500mg");
    await user.click(within(dialog).getByRole("button", { name: "Hold dispense" }));
    await vi.waitFor(() =>
      expect(hold).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: "patient-1", draft: expect.objectContaining({ visitId: "visit-1", items: expect.arrayContaining([expect.objectContaining({ prescriptionItemId: "item-1", medicineId: "med-1" })]) }) }),
        expect.any(String),
      ),
    );
  });

  it("asks for a counter store only when the branch has more than the main store", async () => {
    setup({ stores: true });
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("combobox", { name: "Dispense from store" })).toBeInTheDocument();
  });

  it("shows no store control for a single-store pharmacy", async () => {
    setup();
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByLabelText("Dispense Paracetamol 500mg");
    expect(within(dialog).queryByRole("combobox", { name: "Dispense from store" })).not.toBeInTheDocument();
  });
});

describe("PurchaseDetailPage", () => {
  it("links each received line to its batch label", async () => {
    const { PurchaseDetailPage } = await import("./components/purchase-detail-page");
    const { mockPurchaseSummary } = await import("./test-fixtures");
    vi.spyOn(pharmacyApi, "getPurchase").mockResolvedValue({
      ...mockPurchaseSummary,
      freightMinor: 0, taxMinor: 0, discountMinor: 0, mismatchMinor: null, purchaseOrderId: null, purchaseOrderNumber: null,
      reversedAt: null, reverseReason: null, version: 1,
      lines: [
        { id: "pl-1", medicineId: "med-1", medicineName: "Paracetamol 500mg", batchId: "batch-9", batchNumber: "B-9", expiryDate: "2027-08-31", quantity: 10, freeQuantity: 0, unitCostMinor: 100, mrpMinor: 200, discountMinor: 0, taxPercent: 5, taxMinor: 50, lineTotalMinor: 1050 },
      ],
    });
    renderWithApp(<PurchaseDetailPage purchaseId="pur-1" />, { permissions: ["pharmacy.read", "pharmacy.purchases.read"] });
    const link = await screen.findByRole("link", { name: "Print label" });
    expect(link).toHaveAttribute("href", "/pharmacy/batches/batch-9/label");
  });
});
