import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { hrApi } from "../api/hr-api";
import { leaveApplication, leaveBalance } from "../test-fixtures";
import { ApplyLeaveDialog, MyLeaveCard } from "./leave-page";

const page = <T,>(data: T[]) => ({ data, meta: { page: 1, pageSize: 10, total: data.length } });

describe("MyLeaveCard", () => {
  it("shows each leave type's balance as a tile, and applications with status words", async () => {
    vi.spyOn(hrApi, "ownBalance").mockResolvedValue({ staffId: "s", year: 2026, balances: [leaveBalance(), leaveBalance({ leaveType: { ...leaveBalance().leaveType, id: "lt-2", code: "LWP", name: "Leave without pay", isPaid: false }, remaining: null })] });
    vi.spyOn(hrApi, "ownLeave").mockResolvedValue(page([leaveApplication(), leaveApplication({ id: "l2", status: "REJECTED", decidedByName: "HR Head", decisionNote: "Short-staffed" })]));
    renderWithApp(<MyLeaveCard />, { permissions: ["hr.leave.apply"] });
    const tiles = within(await screen.findByRole("list", { name: "Leave balance" })).getAllByRole("listitem");
    expect(tiles[0]).toHaveTextContent("7 of 12 left");
    expect(tiles[0]).toHaveTextContent("Used 3, waiting 2");
    expect(tiles[1]).toHaveTextContent("Unpaid");
    const table = screen.getByRole("table", { name: "My leave applications" });
    expect(await within(table).findByText("Pending")).toBeInTheDocument();
    expect(within(table).getByText("Rejected")).toBeInTheDocument();
    expect(within(table).getByText("HR Head: Short-staffed")).toBeInTheDocument();
    expect(within(table).getAllByRole("button", { name: "Cancel leave" })).toHaveLength(1);
  });

  it("asks before cancelling a pending application", async () => {
    vi.spyOn(hrApi, "ownBalance").mockResolvedValue({ staffId: "s", year: 2026, balances: [leaveBalance()] });
    vi.spyOn(hrApi, "ownLeave").mockResolvedValue(page([leaveApplication()]));
    const cancel = vi.spyOn(hrApi, "cancelLeave").mockResolvedValue(leaveApplication({ status: "CANCELLED" }));
    renderWithApp(<MyLeaveCard />, { permissions: ["hr.leave.apply"] });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Cancel leave" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel leave" }));
    expect(cancel).toHaveBeenCalledWith("leave-1", 1);
  });
});

describe("ApplyLeaveDialog", () => {
  it("says how many days it will count against the balance, and allows half day only for one day", async () => {
    vi.spyOn(hrApi, "leaveTypes").mockResolvedValue([leaveBalance().leaveType]);
    const apply = vi.spyOn(hrApi, "applyLeave").mockResolvedValue(leaveApplication({ days: 0.5, halfDay: true }));
    const onClose = vi.fn();
    renderWithApp(<ApplyLeaveDialog balances={[leaveBalance()]} onClose={onClose} />, { permissions: ["hr.leave.apply"] });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/Leave type/), await screen.findByRole("option", { name: "Casual leave (7 days left)" }));
    await user.type(screen.getByLabelText(/^From/), "2026-12-10");
    expect(screen.getByLabelText(/^To/)).toHaveValue("2026-12-10");
    expect(screen.getByText(/This counts as/)).toHaveTextContent("This counts as 1 day of Casual leave; 7 days left.");
    await user.clear(screen.getByLabelText(/^To/));
    await user.type(screen.getByLabelText(/^To/), "2026-12-12");
    expect(screen.getByText(/This counts as/)).toHaveTextContent("3 days");
    expect(screen.getByLabelText(/Half day/)).toBeDisabled();
    await user.clear(screen.getByLabelText(/^To/));
    await user.type(screen.getByLabelText(/^To/), "2026-12-10");
    await user.click(screen.getByLabelText(/Half day/));
    expect(screen.getByText(/This counts as/)).toHaveTextContent("0.5 day");
    await user.click(screen.getByRole("button", { name: "Apply for leave" }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(apply.mock.calls[0]![0]).toMatchObject({ leaveTypeId: "lt-1", fromDate: "2026-12-10", toDate: "2026-12-10", halfDay: true });
  });
});
