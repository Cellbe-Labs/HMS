import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { FrontdeskHomePage } from "./frontdesk-home-page";

const useAppointments = vi.hoisted(() => vi.fn());
vi.mock("@/features/appointments", () => ({ useAppointments, DoctorsTodayList: ({ date }: { date: string }) => <p>Doctors on {date}</p> }));

const row = (id: string, status: string) => ({
  id,
  status,
  tokenNumber: 2,
  time: "09:15",
  patient: { id: "p1", mrn: "MRN-1", fullName: "Asha Rao" },
  doctor: { id: "d1", name: "Dr Meera Iyer" },
});

describe("FrontdeskHomePage", () => {
  beforeEach(() => useAppointments.mockReset());

  it("shows today's counts and who has not checked in", () => {
    useAppointments.mockReturnValue({
      isPending: false,
      isError: false,
      data: { data: [row("a1", "BOOKED"), row("a2", "CHECKED_IN"), row("a3", "CHECKED_IN"), row("a4", "NO_SHOW")] },
    });
    renderWithApp(<FrontdeskHomePage />, { permissions: ["appointments.read", "patients.read"] });
    expect(screen.getByRole("button", { name: "Find patient" })).toBeInTheDocument();
    expect(screen.getByText("Asha Rao")).toBeInTheDocument();
    expect(screen.getByText("Waiting").parentElement?.parentElement).toHaveTextContent("2");
    expect(screen.getByRole("link", { name: /Today's queue/ })).toHaveAttribute("href", "/appointments");
    expect(screen.queryByRole("link", { name: /Find patient/ })).not.toBeInTheDocument();
    expect(screen.getByText(/^Doctors on \d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
  });

  it("hides quick actions the role cannot use", () => {
    useAppointments.mockReturnValue({ isPending: true, isError: false, data: undefined });
    renderWithApp(<FrontdeskHomePage />, { permissions: ["frontdesk.enquiry.read"] });
    expect(screen.getByRole("link", { name: "Enquiry desk" })).toHaveAttribute("href", "/frontdesk/enquiry");
    expect(screen.queryByRole("link", { name: "Register patient" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Admit patient" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Find patient" })).not.toBeInTheDocument();
    expect(useAppointments.mock.calls.every(([, opts]) => opts.enabled === false)).toBe(true);
  });
});
