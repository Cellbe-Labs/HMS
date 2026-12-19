import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { billingApi } from "../api/billing-api";
import { account, bill, billingPackage, paymentLink } from "../test-fixtures";
import { BillDetailPage } from "./bill-detail-page";
import { PackagesPage } from "./packages-page";

const page = (rows: ReturnType<typeof billingPackage>[]) => ({ data: rows, meta: { page: 1, pageSize: 25, total: rows.length, totalPages: 1 } });
const draft = bill({ status: "DRAFT", billNumber: null, paidMinor: 0, dueMinor: 0, patientDueMinor: 0, payments: [] });

describe("PackagesPage", () => {
  it("lists packages and adds one", async () => {
    vi.spyOn(billingApi, "listPackages").mockResolvedValue(page([billingPackage()]));
    const create = vi.spyOn(billingApi, "createPackage").mockResolvedValue(billingPackage({ id: "pkg-2", code: "CAT", name: "Cataract" }));
    renderWithApp(<PackagesPage />, { permissions: ["billing.read", "billing.packages.manage"] });
    const table = await screen.findByRole("table", { name: "Packages" });
    expect(await within(table).findByText("Normal delivery")).toBeInTheDocument();
    expect(within(table).getByText("Dressing × 1")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add package" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Code/), "cat");
    await user.type(within(dialog).getByLabelText(/Package name/), "Cataract");
    await user.type(within(dialog).getByLabelText(/Price/), "18000");
    await user.type(within(dialog).getByLabelText(/Tax \(%\)/), "5");
    await user.click(within(dialog).getByRole("button", { name: "Add package" }));
    await vi.waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        { code: "CAT", name: "Cataract", priceMinor: 1_800_000, taxName: "GST", taxRateBasisPoints: 500, validityDays: 30, exclusions: null, isActive: true, services: [] },
        expect.any(String),
      ),
    );
  });

  it("hides Add and Edit without the permission", async () => {
    vi.spyOn(billingApi, "listPackages").mockResolvedValue(page([billingPackage()]));
    renderWithApp(<PackagesPage />, { permissions: ["billing.read"] });
    await screen.findByText("Normal delivery");
    expect(screen.queryByRole("button", { name: "Add package" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });
});

describe("package on a draft bill", () => {
  const cashier = ["billing.read", "billing.bills.create"];

  it("applies a package to a draft bill", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(draft);
    vi.spyOn(billingApi, "getPatientAccount").mockResolvedValue(account());
    vi.spyOn(billingApi, "listPackages").mockResolvedValue(page([billingPackage()]));
    const apply = vi.spyOn(billingApi, "applyPackage").mockResolvedValue(draft);
    renderWithApp(<BillDetailPage billId="bill-1" />, { permissions: cashier });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Apply a package"), "delivery");
    await user.click(await screen.findByRole("button", { name: "Apply Normal delivery" }));
    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith("bill-1", { packageId: "pkg-1", version: 3 }, expect.any(String)));
  });

  it("shows included lines at zero and removes the package", async () => {
    const withPackage = bill({
      ...draft,
      package: { id: "pkg-1", name: "Normal delivery", validUntil: "2026-11-02T04:00:00Z", includes: [{ serviceId: "svc-2", quantity: 1 }] },
      items: [{ ...draft.items[1]!, unitPriceMinor: 0, taxMinor: 0, totalMinor: 0, includedInPackage: true }],
    });
    vi.spyOn(billingApi, "getBill").mockResolvedValue(withPackage);
    vi.spyOn(billingApi, "getPatientAccount").mockResolvedValue(account());
    const remove = vi.spyOn(billingApi, "removePackage").mockResolvedValue(draft);
    renderWithApp(<BillDetailPage billId="bill-1" />, { permissions: cashier });
    expect(await screen.findByText("Package: Normal delivery")).toBeInTheDocument();
    expect(screen.getByText("Included in the package, at zero")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Remove package" }));
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith("bill-1", 3, expect.any(String)));
  });
});

describe("payment links on a final bill", () => {
  const desk = ["billing.read", "billing.payments.record", "billing.payment_links.manage"];

  it("makes a link for the patient's balance", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(bill());
    vi.spyOn(billingApi, "getPatientAccount").mockResolvedValue(account());
    vi.spyOn(billingApi, "listPaymentLinks").mockResolvedValue({ data: [], gatewayEnabled: false });
    const create = vi.spyOn(billingApi, "createPaymentLink").mockResolvedValue(paymentLink());
    renderWithApp(<BillDetailPage billId="bill-1" />, { permissions: desk });
    expect(await screen.findByText(/Online payment is switched off/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Make payment link for ₹536.00" }));
    await vi.waitFor(() => expect(create).toHaveBeenCalledWith("bill-1", {}, expect.any(String)));
  });

  it("marks an open link paid by hand", async () => {
    vi.spyOn(billingApi, "getBill").mockResolvedValue(bill());
    vi.spyOn(billingApi, "getPatientAccount").mockResolvedValue(account());
    vi.spyOn(billingApi, "listPaymentLinks").mockResolvedValue({ data: [paymentLink()], gatewayEnabled: false });
    const markPaid = vi.spyOn(billingApi, "markPaymentLinkPaid").mockResolvedValue(paymentLink({ status: "PAID" }));
    renderWithApp(<BillDetailPage billId="bill-1" />, { permissions: desk });
    const user = userEvent.setup();
    expect(await screen.findByText("Not sent: online payment is off")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Make payment link/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark paid" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Reference/), "UTR-1");
    await user.click(within(dialog).getByRole("button", { name: "Record payment" }));
    await vi.waitFor(() => expect(markPaid).toHaveBeenCalledWith("link-1", { mode: "UPI", reference: "UTR-1", version: 1 }, expect.any(String)));
  });
});
