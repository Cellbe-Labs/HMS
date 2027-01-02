import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { CashReconcile, rupeesToMinor, ShiftCashPage, zonedInstant } from "./shift-cash-page";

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
const signOff = vi.hoisted(() => vi.fn());
vi.mock("@/features/billing", () => ({ useShiftCash, useSignOffShift: () => ({ mutate: signOff, isPending: false, isSuccess: false }), useShiftHandovers: () => ({ isError: false, data: { data: [], meta: { page: 1, pageSize: 10, total: 0 } } }), PAYMENT_MODE_LABELS: { CASH: "Cash", CARD: "Card", UPI: "UPI", BANK_TRANSFER: "Bank transfer", CHEQUE: "Cheque", ADVANCE: "From deposit" } }));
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

  it("picks a shift from the quick buttons, and a night shift ends the next morning", async () => {
    useShiftCash.mockReturnValue({ isError: false, data: undefined });
    const { default: userEvent } = await import("@testing-library/user-event");
    renderWithApp(<ShiftCashPage />, { permissions: ["billing.payments.record"] });
    await userEvent.click(screen.getByRole("button", { name: "Night 20:00-08:00" }));
    expect(screen.getByLabelText("From")).toHaveValue("20:00");
    expect(screen.getByLabelText("Until")).toHaveValue("08:00");
    const range = useShiftCash.mock.calls.at(-1)![0] as { from: string; to: string };
    expect(new Date(range.to).getTime() - new Date(range.from).getTime()).toBe(12 * 3600_000);
  });

  it("works out the difference between counted cash and what should be in the drawer", () => {
    expect(rupeesToMinor("1,300")).toBeNull();
    expect(rupeesToMinor("2500.50")).toBe(250050);
    renderWithApp(<CashReconcile expectedMinor={130000} opening="500" counted="1750" signedBy="" onOpening={() => {}} onCounted={() => {}} onSignedBy={() => {}} currency="INR" />);
    expect(screen.getByText("Short by ₹50.00")).toBeInTheDocument();
  });

  it("warns when the shift has no length and asks for nothing", async () => {
    useShiftCash.mockReturnValue({ isError: false, data: undefined });
    const { default: userEvent } = await import("@testing-library/user-event");
    renderWithApp(<ShiftCashPage />, { permissions: ["billing.payments.record"] });
    const until = screen.getByLabelText("Until");
    await userEvent.clear(until);
    await userEvent.type(until, "08:00");
    expect(screen.getByText("Check the times")).toBeInTheDocument();
    expect(useShiftCash).toHaveBeenLastCalledWith(null);
  });
});

describe("ShiftCashPage sign-off", () => {
  it("saves the count when signed off, and needs a counted amount first", async () => {
    useShiftCash.mockReturnValue({ isError: false, data: shift });
    const { default: userEvent } = await import("@testing-library/user-event");
    renderWithApp(<ShiftCashPage />, { permissions: ["billing.payments.record"] });
    expect(screen.getByRole("button", { name: "Sign off and save" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Opening cash/), "500");
    await userEvent.type(screen.getByLabelText(/Counted cash/), "1800");
    await userEvent.click(screen.getByRole("button", { name: "Sign off and save" }));
    expect(signOff).toHaveBeenCalledWith(expect.objectContaining({ openingCashMinor: 50000, countedCashMinor: 180000 }), expect.anything());
    expect(screen.getByText("No shifts signed off yet.")).toBeInTheDocument();
  });
});
