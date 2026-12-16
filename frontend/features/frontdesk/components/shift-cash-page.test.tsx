import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { ShiftCashPage, zonedInstant } from "./shift-cash-page";

const hospital = { id: "h1", name: "City Hospital", legalName: null, logoUrl: null, addressLine1: null, addressLine2: null, city: null, state: null, postalCode: null, phone: null, email: null, website: null, taxNumber: null, registrationNumber: null };
const shift = {
  userId: "u1",
  from: "2026-12-10T02:30:00.000Z",
  to: "2026-12-10T14:30:00.000Z",
  byMode: [
    { mode: "CASH", receivedMinor: 150000, refundedMinor: 20000, netMinor: 130000, count: 4 },
    { mode: "CARD", receivedMinor: 0, refundedMinor: 0, netMinor: 0, count: 0 },
    { mode: "UPI", receivedMinor: 50000, refundedMinor: 0, netMinor: 50000, count: 1 },
  ],
  receivedMinor: 200000,
  refundedMinor: 20000,
  netMinor: 180000,
};
const useShiftCash = vi.hoisted(() => vi.fn());
vi.mock("@/features/billing", () => ({ useShiftCash, PAYMENT_MODE_LABELS: { CASH: "Cash", CARD: "Card", UPI: "UPI", BANK_TRANSFER: "Bank transfer", CHEQUE: "Cheque", ADVANCE: "From deposit" } }));
vi.mock("@/features/settings", () => ({ useHospital: () => ({ isPending: false, isError: false, data: hospital }) }));

describe("zonedInstant", () => {
  it("turns hospital local time into UTC", () => {
    expect(zonedInstant("Asia/Kolkata", "2026-12-10", "08:00")).toBe("2026-12-10T02:30:00.000Z");
  });
});

describe("ShiftCashPage", () => {
  it("shows the shift totals by mode with a grand total", () => {
    useShiftCash.mockReturnValue({ isError: false, data: shift });
    renderWithApp(<ShiftCashPage />, { permissions: ["billing.payments.record"] });
    const table = screen.getByRole("table", { name: "Shift cash by payment mode" });
    const cash = within(table).getByRole("row", { name: /Cash/ });
    expect(cash).toHaveTextContent("1,500.00");
    expect(cash).toHaveTextContent("1,300.00");
    expect(within(table).getByRole("row", { name: /Total/ })).toHaveTextContent("1,800.00");
    expect(screen.getByRole("button", { name: /Print/ })).toBeInTheDocument();
  });

  it("warns when the shift ends before it starts and asks for nothing", async () => {
    useShiftCash.mockReturnValue({ isError: false, data: undefined });
    const { default: userEvent } = await import("@testing-library/user-event");
    renderWithApp(<ShiftCashPage />, { permissions: ["billing.payments.record"] });
    const until = screen.getByLabelText("Until");
    await userEvent.clear(until);
    await userEvent.type(until, "07:00");
    expect(screen.getByText("Check the times")).toBeInTheDocument();
    expect(useShiftCash).toHaveBeenLastCalledWith(null);
  });
});
