import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { pharmacyApi } from "./api/pharmacy-api";
import { pricingApi } from "./api/pricing-api";
import { barsOf, canEncode128, encodeCode128 } from "./barcode";
import { MedicineImportPage } from "./components/medicine-import-page";
import { MedicinesPage } from "./components/medicines-page";
import { NewSalePage } from "./components/new-sale-page";
import { PriceListsPage } from "./components/price-list-pages";
import { SchemesPage } from "./components/schemes-page";
import { checkImportText, priceListItemSchema, priceListSchema, schemeSchema } from "./schemas/pricing-schemas";
import { priceChangeNeedsReason } from "./schemas/pharmacy-schemas";
import { mockBarcodeLookup, mockBatchSummary, mockImportResult, mockMedicineDetail, mockMedicineSummary, mockPriceList, mockScheme } from "./test-fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/settings", () => ({ useHospital: () => ({ isPending: false, isError: false, data: { name: "Test Hospital", state: "Karnataka" } }) }));

const page = <T,>(data: T[]) => ({ data, meta: { page: 1, pageSize: 25, total: data.length } });

describe("Code 128", () => {
  it("encodes with the right checksum and stop pattern", () => {
    // "A" in subset B: start B (104) + 'A' (33) -> checksum (104 + 33) % 103 = 34.
    const code = encodeCode128("A");
    // start (6) + char (6) + checksum (6) + stop (7) modules widths sum: each 11 modules, stop 13.
    expect(code.modules).toBe(11 * 3 + 13);
    expect(code.widths.slice(0, 6)).toEqual([2, 1, 1, 2, 1, 4]);
    expect(barsOf(code)[0]).toEqual({ x: 0, width: 2 });
  });
  it("refuses characters it cannot draw", () => {
    expect(canEncode128("AB-12")).toBe(true);
    expect(canEncode128("")).toBe(false);
    expect(canEncode128("é")).toBe(false);
    expect(() => encodeCode128("é")).toThrow();
  });
});

describe("pricing schemas", () => {
  it("validates a price list", () => {
    expect(priceListSchema.safeParse({ name: "", kind: "STAFF", discountPercent: "10", isActive: true }).success).toBe(false);
    expect(priceListSchema.safeParse({ name: "Staff", kind: "STAFF", discountPercent: "101", isActive: true }).success).toBe(false);
    expect(priceListSchema.parse({ name: " Staff ", kind: "STAFF", discountPercent: "10", isActive: true })).toEqual({ name: "Staff", kind: "STAFF", discountPercent: 10, isActive: true });
  });
  it("needs a price or a percentage on a price list item", () => {
    expect(priceListItemSchema.safeParse({ medicineId: "m", price: "", discountPercent: "" }).success).toBe(false);
    expect(priceListItemSchema.safeParse({ medicineId: "m", price: "12.50", discountPercent: "" }).success).toBe(true);
    expect(priceListItemSchema.safeParse({ medicineId: "m", price: "", discountPercent: "150" }).success).toBe(false);
  });
  it("validates a scheme", () => {
    const ok = { medicineId: "m", buyQty: "10", freeQty: "1", fromDate: "2026-12-01", toDate: "", isActive: true };
    expect(schemeSchema.parse(ok)).toMatchObject({ buyQty: 10, freeQty: 1, toDate: null });
    expect(schemeSchema.safeParse({ ...ok, freeQty: "0" }).success).toBe(false);
    expect(schemeSchema.safeParse({ ...ok, toDate: "2026-11-01" }).success).toBe(false);
  });
  it("checks the import text and price changes", () => {
    expect(checkImportText("")).toMatch(/empty/);
    expect(checkImportText("code,name")).toMatch(/header line/);
    expect(checkImportText("code,name\nA,B")).toBeNull();
    const before = { priceMinor: 100, taxPercent: 5, hsnCode: null };
    expect(priceChangeNeedsReason(before, before)).toBe(false);
    expect(priceChangeNeedsReason(before, { ...before, priceMinor: 200 })).toBe(true);
    expect(priceChangeNeedsReason(before, { ...before, hsnCode: "3004" })).toBe(true);
  });
});

describe("medicine form", () => {
  it("asks why when the price changes, and shows a taken barcode on its field", async () => {
    vi.spyOn(pharmacyApi, "listMedicines").mockResolvedValue(page([mockMedicineSummary]));
    vi.spyOn(pharmacyApi, "getMedicine").mockResolvedValue(mockMedicineDetail);
    const update = vi.spyOn(pharmacyApi, "updateMedicine").mockRejectedValue(new ApiError(409, { code: "BARCODE_IN_USE", message: "Taken", details: null }));
    const user = userEvent.setup();
    renderWithApp(<MedicinesPage />, { permissions: ["pharmacy.read", "pharmacy.medicines.manage"] });
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    const price = await screen.findByLabelText(/^Price/);
    await user.clear(price);
    await user.type(price, "30");
    expect(await screen.findByLabelText(/Why is it changing/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Say why the price/)).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Why is it changing/), "New rate");
    await user.type(screen.getByLabelText("Barcode"), "8901234567890");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![1]).toMatchObject({ priceMinor: 3000, changeReason: "New rate", barcode: "8901234567890" });
    expect(await screen.findByText("Another medicine already has this barcode.")).toBeInTheDocument();
  });

  it("loads the price history only when opened", async () => {
    vi.spyOn(pharmacyApi, "listMedicines").mockResolvedValue(page([mockMedicineSummary]));
    vi.spyOn(pharmacyApi, "getMedicine").mockResolvedValue(mockMedicineDetail);
    const history = vi.spyOn(pricingApi, "priceHistory").mockResolvedValue(page([{ id: "c1", field: "priceMinor" as const, oldValue: "2000", newValue: "2500", reason: "Supplier rate", changedByName: "Asha", changedAt: "2026-12-01T05:00:00.000Z" }]));
    const user = userEvent.setup();
    renderWithApp(<MedicinesPage />, { permissions: ["pharmacy.read", "pharmacy.medicines.manage"] });
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(await screen.findByRole("button", { name: "Show price history" }));
    expect(await screen.findByText("Supplier rate", { exact: false })).toBeInTheDocument();
    expect(history).toHaveBeenCalledWith("med-1", { page: 1, pageSize: 5 });
  });
});

describe("price lists and schemes", () => {
  it("lists price lists and hides Add without the pricing permission", async () => {
    vi.spyOn(pricingApi, "listPriceLists").mockResolvedValue(page([mockPriceList]));
    renderWithApp(<PriceListsPage />, { permissions: ["pharmacy.read"] });
    expect(await screen.findByRole("link", { name: "Staff rate" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add price list/ })).not.toBeInTheDocument();
  });

  it("adds a price list", async () => {
    vi.spyOn(pricingApi, "listPriceLists").mockResolvedValue(page([]));
    const create = vi.spyOn(pricingApi, "createPriceList").mockResolvedValue(mockPriceList);
    const user = userEvent.setup();
    renderWithApp(<PriceListsPage />, { permissions: ["pharmacy.read", "pharmacy.pricing.manage"] });
    await user.click(await screen.findByRole("button", { name: /Add price list/ }));
    await user.type(await screen.findByLabelText(/^Name/), "Staff rate");
    await user.clear(screen.getByLabelText(/Percent off the general price/));
    await user.type(screen.getByLabelText(/Percent off the general price/), "10");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add price list" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toEqual({ name: "Staff rate", kind: "GENERAL", discountPercent: 10, isActive: true });
  });

  it("lists schemes in words", async () => {
    vi.spyOn(pricingApi, "listSchemes").mockResolvedValue(page([mockScheme]));
    renderWithApp(<SchemesPage />, { permissions: ["pharmacy.read", "pharmacy.pricing.manage"] });
    expect(await screen.findByText("Buy 10 get 1 free")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Schemes" })).getByText("Running")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop scheme" })).toBeInTheDocument();
  });
});

describe("medicine import", () => {
  it("checks the file first, then imports only after the check", async () => {
    const run = vi
      .spyOn(pricingApi, "importMedicines")
      .mockResolvedValueOnce(mockImportResult)
      .mockResolvedValueOnce({ ...mockImportResult, dryRun: false, created: 1, valid: 1 });
    const user = userEvent.setup();
    renderWithApp(<MedicineImportPage />, { permissions: ["pharmacy.read", "pharmacy.medicines.manage"] });
    const file = new File(["code,name,form,price\nAMOX250,Amoxicillin,Capsule,40"], "meds.csv", { type: "text/csv" });
    await user.upload(screen.getByLabelText("CSV file"), file);
    await user.click(await screen.findByRole("button", { name: "Check the file" }));
    expect(await screen.findByText("Code PARACET500 is already used")).toBeInTheDocument();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }));
    expect(run).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Import 1 medicine" }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1]![0]).toMatchObject({ dryRun: false });
  });

  it("refuses an empty file", async () => {
    const user = userEvent.setup();
    renderWithApp(<MedicineImportPage />, { permissions: ["pharmacy.read", "pharmacy.medicines.manage"] });
    await user.upload(screen.getByLabelText("CSV file"), new File([""], "empty.csv", { type: "text/csv" }));
    expect(await screen.findByText("The file is empty.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check the file" })).toBeDisabled();
  });
});

describe("barcode scan on the sale screen", () => {
  it("adds the batch found by GET /pharmacy/barcode/:code", async () => {
    vi.spyOn(pharmacyApi, "listMedicines").mockResolvedValue(page([mockMedicineSummary]));
    vi.spyOn(pharmacyApi, "getMedicine").mockResolvedValue(mockMedicineDetail);
    const listBatches = vi.spyOn(pharmacyApi, "listBatches").mockResolvedValue(page([mockBatchSummary]));
    const barcode = vi.spyOn(pricingApi, "barcode").mockResolvedValue(mockBarcodeLookup);
    const user = userEvent.setup();
    renderWithApp(<NewSalePage />, { permissions: ["pharmacy.read", "pharmacy.dispense"] });
    await user.type(await screen.findByLabelText(/Scan or search/), "8901234567890{Enter}");
    await waitFor(() => expect(barcode).toHaveBeenCalledWith("8901234567890"));
    await waitFor(() => expect(screen.getByLabelText(/^Qty/)).toHaveValue("1"));
    expect(listBatches).not.toHaveBeenCalled();
  });

  it("falls back to the batch search when the barcode matches nothing", async () => {
    vi.spyOn(pharmacyApi, "listMedicines").mockResolvedValue(page([mockMedicineSummary]));
    vi.spyOn(pharmacyApi, "getMedicine").mockResolvedValue(mockMedicineDetail);
    const listBatches = vi.spyOn(pharmacyApi, "listBatches").mockResolvedValue(page([mockBatchSummary]));
    vi.spyOn(pricingApi, "barcode").mockResolvedValue(null);
    const user = userEvent.setup();
    renderWithApp(<NewSalePage />, { permissions: ["pharmacy.read", "pharmacy.dispense"] });
    await user.type(await screen.findByLabelText(/Scan or search/), `${mockBatchSummary.batchNumber}{Enter}`);
    await waitFor(() => expect(listBatches).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText(/^Qty/)).toHaveValue("1"));
  });
});
