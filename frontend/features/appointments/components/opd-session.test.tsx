import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { appointmentsApi } from "../api/appointments-api";
import { delaySchema } from "../schemas/appointment-schemas";
import { doctorDay, doctorSlots } from "../test-fixtures";
import { SlotPicker } from "./slot-picker";
import type { OpdSession } from "../types";
import { DoctorsTodayList } from "./doctors-today";
import { MyOpdCard, OpdSessionControls } from "./opd-session-controls";

const saved = (overrides: Partial<OpdSession> = {}): OpdSession => ({
  doctorId: "doc-1",
  date: "2026-10-30",
  sessionStatus: "IN_PROGRESS",
  sessionStartedAt: "2026-10-30T03:35:00Z",
  sessionPausedAt: null,
  sessionEndedAt: null,
  delayMinutes: null,
  delayReason: null,
  sessionVersion: 1,
  ...overrides,
});

describe("delaySchema", () => {
  it("needs minutes and a plain reason", () => {
    expect(delaySchema.safeParse({ delayMinutes: "20", delayReason: "In surgery" }).data).toEqual({ delayMinutes: 20, delayReason: "In surgery" });
    expect(delaySchema.safeParse({ delayMinutes: "0", delayReason: "x" }).success).toBe(false);
    expect(delaySchema.safeParse({ delayMinutes: "20", delayReason: " " }).error?.issues[0]?.message).toBe("Say why, in a few words");
  });
});

describe("OpdSessionControls", () => {
  it("starts a not-started OPD with the version it loaded", async () => {
    const change = vi.spyOn(appointmentsApi, "changeSession").mockResolvedValue(saved());
    renderWithApp(<OpdSessionControls doctor={doctorDay()} />);
    expect(screen.getByText("OPD not started")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /End OPD/ })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: /Start OPD/ }));
    await vi.waitFor(() => expect(change).toHaveBeenCalledWith({ doctorId: "doc-1", action: "START", confirm: false, version: 0 }, expect.any(String)));
  });

  it("offers pause and end while running, and resume while paused", () => {
    const { unmount } = renderWithApp(<OpdSessionControls doctor={doctorDay({ sessionStatus: "IN_PROGRESS", sessionVersion: 2 })} />);
    expect(screen.getByText("OPD running")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pause OPD/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /End OPD/ })).toBeInTheDocument();
    unmount();
    renderWithApp(<OpdSessionControls doctor={doctorDay({ sessionStatus: "PAUSED", sessionVersion: 3 })} />);
    expect(screen.getByRole("button", { name: /Resume OPD/ })).toBeInTheDocument();
  });

  it("lists the patients still open before ending, and ends only when confirmed", async () => {
    const change = vi
      .spyOn(appointmentsApi, "changeSession")
      .mockRejectedValueOnce(
        new ApiError(422, {
          code: "PATIENTS_WAITING",
          message: "2 patients are still booked, waiting or with the doctor.",
          details: { patients: [{ id: "a1", tokenNumber: 3, name: "Asha Rao", status: "CHECKED_IN" }, { id: "a2", tokenNumber: 4, name: "Ramesh Kumar", status: "BOOKED" }] },
        }),
      )
      .mockResolvedValueOnce(saved({ sessionStatus: "ENDED" }));
    const user = userEvent.setup();
    renderWithApp(<OpdSessionControls doctor={doctorDay({ sessionStatus: "IN_PROGRESS", sessionVersion: 2 })} />);
    await user.click(screen.getByRole("button", { name: /End OPD/ }));
    const first = await screen.findByRole("dialog", { name: "End Dr Meera Iyer's OPD for today?" });
    await user.click(within(first).getByRole("button", { name: "End OPD" }));
    const dialog = await screen.findByRole("dialog", { name: "End OPD with patients still open?" });
    expect(within(dialog).getByText(/Asha Rao/)).toBeInTheDocument();
    expect(within(dialog).getByText("Waiting")).toBeInTheDocument();
    expect(within(dialog).getByText(/Ramesh Kumar/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "End OPD anyway" }));
    await vi.waitFor(() => expect(change).toHaveBeenLastCalledWith({ doctorId: "doc-1", action: "END", confirm: true, version: 2 }, expect.any(String)));
  });

  it("always asks before ending, and sends nothing when the desk keeps OPD open", async () => {
    const change = vi.spyOn(appointmentsApi, "changeSession").mockResolvedValue(saved({ sessionStatus: "ENDED" }));
    const user = userEvent.setup();
    renderWithApp(<OpdSessionControls doctor={doctorDay({ sessionStatus: "IN_PROGRESS", sessionVersion: 2 })} />);
    await user.click(screen.getByRole("button", { name: /End OPD/ }));
    const dialog = await screen.findByRole("dialog", { name: "End Dr Meera Iyer's OPD for today?" });
    expect(within(dialog).getByText(/cannot be started again today/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep OPD open" }));
    expect(change).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /End OPD/ }));
    await user.click(within(await screen.findByRole("dialog", { name: /for today\?/ })).getByRole("button", { name: "End OPD" }));
    await vi.waitFor(() => expect(change).toHaveBeenCalledWith({ doctorId: "doc-1", action: "END", confirm: false, version: 2 }, expect.any(String)));
  });

  it("posts a delay with minutes and a reason", async () => {
    const setDelay = vi.spyOn(appointmentsApi, "setDelay").mockResolvedValue(saved({ delayMinutes: 20, delayReason: "In surgery" }));
    const user = userEvent.setup();
    renderWithApp(<OpdSessionControls doctor={doctorDay()} />);
    await user.click(screen.getByRole("button", { name: /Post delay/ }));
    const minutes = await screen.findByLabelText(/Minutes late/);
    await user.clear(minutes);
    await user.type(minutes, "20");
    await user.type(screen.getByLabelText(/Reason/), "In surgery");
    await user.click(within(screen.getByRole("dialog", { name: /running late/ })).getByRole("button", { name: "Post delay" }));
    await vi.waitFor(() => expect(setDelay).toHaveBeenCalledWith({ doctorId: "doc-1", delayMinutes: 20, delayReason: "In surgery", version: 0 }));
  });

  it("offers nothing to change once the OPD has ended, or on leave", () => {
    const { unmount } = renderWithApp(<OpdSessionControls doctor={doctorDay({ sessionStatus: "ENDED" })} />);
    expect(screen.getByText("OPD ended")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    unmount();
    renderWithApp(<OpdSessionControls doctor={doctorDay({ onLeave: true })} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/On leave today/)).toBeInTheDocument();
  });
});

describe("MyOpdCard", () => {
  it("shows the doctor's own OPD, and nothing for a login that is not a doctor on duty", async () => {
    vi.spyOn(appointmentsApi, "myOpd").mockResolvedValueOnce(doctorDay({ sessionStatus: "IN_PROGRESS" }));
    const { unmount } = renderWithApp(<MyOpdCard />, { permissions: ["appointments.session.run"] });
    expect(await screen.findByRole("heading", { name: "Your OPD today" })).toBeInTheDocument();
    expect(screen.getByText("OPD running")).toBeInTheDocument();
    unmount();
    vi.spyOn(appointmentsApi, "myOpd").mockResolvedValueOnce(null);
    const { container } = renderWithApp(<MyOpdCard />, { permissions: ["appointments.session.run"] });
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe("DoctorsTodayList", () => {
  it("shows each doctor's OPD status and delay in words beside them", async () => {
    vi.spyOn(appointmentsApi, "listDoctors").mockResolvedValue([doctorDay({ sessionStatus: "PAUSED", delayMinutes: 20, delayReason: "Ward round" })]);
    renderWithApp(<DoctorsTodayList date="2026-10-30" />, { permissions: ["appointments.read"] });
    expect(await screen.findByText("OPD paused")).toBeInTheDocument();
    expect(screen.getByText("Running 20 min late: Ward round")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Manage OPD/ })).not.toBeInTheDocument();
  });

  it("lets the desk open a doctor's OPD controls in the row", async () => {
    vi.spyOn(appointmentsApi, "listDoctors").mockResolvedValue([doctorDay()]);
    const change = vi.spyOn(appointmentsApi, "changeSession").mockResolvedValue(saved());
    const user = userEvent.setup();
    renderWithApp(<DoctorsTodayList date="2026-10-30" />, { permissions: ["appointments.read", "appointments.session.manage"] });
    await user.click(await screen.findByRole("button", { name: /Manage OPD/ }));
    await user.click(screen.getByRole("button", { name: /Start OPD/ }));
    await vi.waitFor(() => expect(change).toHaveBeenCalledWith({ doctorId: "doc-1", action: "START", confirm: false, version: 0 }, expect.any(String)));
  });
});

describe("SlotPicker after the OPD has ended", () => {
  it("says so instead of offering slots", async () => {
    vi.spyOn(appointmentsApi, "getSlots").mockResolvedValue(doctorSlots({ doctor: doctorDay({ sessionStatus: "ENDED" }) }));
    renderWithApp(<SlotPicker doctorId="doc-1" date="2026-10-30" value="" onChange={vi.fn()} />);
    expect(await screen.findByText(/Dr Meera Iyer has ended OPD for today/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Time" })).not.toBeInTheDocument();
  });
});
