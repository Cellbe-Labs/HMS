import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { hrApi } from "../api/hr-api";
import { correctionRequest } from "../test-fixtures";
import { canRequestFor, CorrectionRequests, MyCorrectionsCard, RequestCorrectionDialog } from "./corrections";

const page = <T,>(data: T[]) => ({ data, meta: { page: 1, pageSize: 25, total: data.length } });

describe("canRequestFor", () => {
  it("allows today and the last 30 days only", () => {
    expect(canRequestFor("2026-12-20", "2026-12-20")).toBe(true);
    expect(canRequestFor("2026-11-20", "2026-12-20")).toBe(true);
    expect(canRequestFor("2026-11-19", "2026-12-20")).toBe(false);
    expect(canRequestFor("2026-12-21", "2026-12-20")).toBe(false);
  });
});

describe("RequestCorrectionDialog", () => {
  it("sends the day, type, times and reason", async () => {
    const send = vi.spyOn(hrApi, "requestCorrection").mockResolvedValue(correctionRequest());
    const onClose = vi.fn();
    renderWithApp(<RequestCorrectionDialog date="2026-12-04" onClose={onClose} />, { permissions: ["hr.attendance.self"] });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/What happened/), "ON_DUTY");
    expect(screen.getByText(/camp, training, a home visit/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Check-in time/), "09:00");
    await user.type(screen.getByLabelText(/Check-out time/), "17:30");
    await user.type(screen.getByLabelText(/Reason/), "Health camp at Narela");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(send.mock.calls[0]![0]).toEqual({ workDate: "2026-12-04", kind: "ON_DUTY", checkInTime: "09:00", checkOutTime: "17:30", reason: "Health camp at Narela" });
  });

  it("refuses the same check-in and check-out time, and shows the API's refusal", async () => {
    vi.spyOn(hrApi, "requestCorrection").mockRejectedValue(new ApiError(422, { code: "CORRECTION_PENDING", message: "You already have a request waiting for this day.", details: null }));
    renderWithApp(<RequestCorrectionDialog date="2026-12-04" onClose={() => {}} />, { permissions: ["hr.attendance.self"] });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Check-in time/), "09:00");
    await user.type(screen.getByLabelText(/Check-out time/), "09:00");
    await user.type(screen.getByLabelText(/Reason/), "GPS did not work");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("The check-out must be after the check-in")).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Check-out time/));
    await user.type(screen.getByLabelText(/Check-out time/), "17:00");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("You already have a request waiting for this day.")).toBeInTheDocument();
  });
});

describe("MyCorrectionsCard", () => {
  it("lists my requests with their status word and cancels a pending one", async () => {
    vi.spyOn(hrApi, "ownCorrections").mockResolvedValue(page([correctionRequest(), correctionRequest({ id: "corr-2", status: "APPROVED", decidedByName: "HR Head" })]));
    const cancel = vi.spyOn(hrApi, "decideCorrection").mockResolvedValue(correctionRequest({ status: "CANCELLED" }));
    renderWithApp(<MyCorrectionsCard />, { permissions: ["hr.attendance.self"] });
    const table = await screen.findByRole("table", { name: "My on-duty and correction requests" });
    expect(await within(table).findByText("Pending")).toBeInTheDocument();
    expect(within(table).getByText("Approved")).toBeInTheDocument();
    expect(within(table).getAllByText("09:00–17:30")).toHaveLength(2);
    const buttons = within(table).getAllByRole("button", { name: "Cancel request" });
    expect(buttons).toHaveLength(1);
    const user = userEvent.setup();
    await user.click(buttons[0]!);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel request" }));
    expect(cancel).toHaveBeenCalledWith("corr-1", "cancel", 1, null);
  });
});

describe("CorrectionRequests (HR)", () => {
  it("approves a pending request with a note", async () => {
    const list = vi.spyOn(hrApi, "listCorrections").mockResolvedValue(page([correctionRequest()]));
    const decide = vi.spyOn(hrApi, "decideCorrection").mockResolvedValue(correctionRequest({ status: "APPROVED" }));
    renderWithApp(<CorrectionRequests />, { permissions: ["hr.read", "hr.attendance.manage"] });
    expect(list.mock.calls[0]![0]).toMatchObject({ status: "PENDING" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("on duty on 4 Dec 2026");
    await user.type(within(dialog).getByLabelText(/Note/), "Camp roster confirmed");
    await user.click(within(dialog).getByRole("button", { name: "Approve request" }));
    expect(decide).toHaveBeenCalledWith("corr-1", "approve", 1, "Camp roster confirmed");
  });

  it("shows no decision buttons without hr.attendance.manage", async () => {
    vi.spyOn(hrApi, "listCorrections").mockResolvedValue(page([correctionRequest()]));
    renderWithApp(<CorrectionRequests />, { permissions: ["hr.read"] });
    expect(await screen.findByText("Ravi Ward")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });
});
