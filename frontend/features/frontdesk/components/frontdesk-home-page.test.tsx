import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { FrontdeskHomePage } from "./frontdesk-home-page";

const useAppointments = vi.hoisted(() => vi.fn());
const useAppointmentSummary = vi.hoisted(() => vi.fn());
const useFeesPending = vi.hoisted(() => vi.fn());
vi.mock("@/features/billing", () => ({ useFeesPending }));
vi.mock("@/features/appointments", () => ({ useAppointments, useAppointmentSummary, DoctorsTodayList: ({ date }: { date: string }) => <p>Doctors on {date}</p> }));

const row = (id: string, status: string) => ({
  id,
  status,
  tokenNumber: 2,
  time: "09:15",
  patient: { id: "p1", mrn: "MRN-1", fullName: "Asha Rao" },
  doctor: { id: "d1", name: "Dr Meera Iyer" },
});

describe("FrontdeskHomePage", () => {
  beforeEach(() => {
    useAppointments.mockReset();
    useAppointmentSummary.mockReset();
    useFeesPending.mockReset();
    useFeesPending.mockReturnValue({ isPending: false, data: { date: "2026-12-10", count: 3, dueMinor: 125000 } });
  });

  it("shows today's counts and who has not checked in", async () => {
    useAppointments.mockReturnValue({
      isPending: false,
      isError: false,
      data: { data: [row("a1", "BOOKED")] },
    });
    useAppointmentSummary.mockReturnValue({ isPending: false, data: { booked: 1, checkedIn: 2, inConsultation: 0, completed: 0, noShow: 1 } });
    renderWithApp(<FrontdeskHomePage />, { permissions: ["appointments.read", "patients.read"] });
    expect(screen.getByRole("button", { name: "Find patient" })).toBeInTheDocument();
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(screen.getByText("Waiting").parentElement?.parentElement).toHaveTextContent("2");
    expect(screen.queryByRole("link", { name: /Today's queue/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("link", { name: /Today's queue/ })).toHaveAttribute("href", "/appointments");
    expect(screen.queryByRole("link", { name: /Find patient/ })).not.toBeInTheDocument();
    expect(screen.getByText(/^Doctors on \d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
  });

  it("hides quick actions the role cannot use", async () => {
    useAppointments.mockReturnValue({ isPending: true, isError: false, data: undefined });
    useAppointmentSummary.mockReturnValue({ isPending: true, data: undefined });
    renderWithApp(<FrontdeskHomePage />, { permissions: ["frontdesk.enquiry.read"] });
    await userEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("link", { name: "Information desk" })).toHaveAttribute("href", "/frontdesk/enquiry");
    expect(screen.queryByRole("link", { name: "Register patient" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Admit patient" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find patient" })).not.toBeInTheDocument();
    expect(useAppointments.mock.calls.every(([, opts]) => opts.enabled === false)).toBe(true);
    expect(useAppointmentSummary.mock.calls.every(([, opts]) => opts.enabled === false)).toBe(true);
  });

  it("links Admit patient to the admit page for roles that may admit", async () => {
    useAppointments.mockReturnValue({ isPending: true, isError: false, data: undefined });
    useAppointmentSummary.mockReturnValue({ isPending: true, data: undefined });
    renderWithApp(<FrontdeskHomePage />, { permissions: ["ipd.admit"] });
    await userEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("link", { name: "Admit patient" })).toHaveAttribute("href", "/ipd/admit");
  });

  it("shows the day's unpaid OPD bills to roles that can read billing", () => {
    useAppointments.mockReturnValue({ isPending: true, isError: false, data: undefined });
    useAppointmentSummary.mockReturnValue({ isPending: true, data: undefined });
    renderWithApp(<FrontdeskHomePage />, { permissions: ["appointments.read", "billing.read"] });
    const card = screen.getByText("Fees pending").parentElement?.parentElement;
    expect(card).toHaveTextContent("3");
    expect(card).toHaveTextContent("1,250.00");
    expect(useFeesPending).toHaveBeenCalledWith(expect.any(String), true);
  });
});
