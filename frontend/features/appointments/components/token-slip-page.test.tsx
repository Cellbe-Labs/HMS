import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import * as settings from "@/features/settings";
import { appointmentsApi } from "../api/appointments-api";
import { appointment } from "../test-fixtures";
import { AppointmentsTable } from "./appointments-table";
import { TokenSlipPage } from "./token-slip-page";

describe("TokenSlipPage", () => {
  it("shows the token, patient, doctor and room, or walk-in", async () => {
    vi.spyOn(settings, "useHospital").mockReturnValue({ isPending: false, isError: false, data: { name: "Test Hospital" } } as never);
    vi.spyOn(appointmentsApi, "get").mockResolvedValue(appointment({ kind: "WALK_IN", time: null, tokenNumber: 7 }));
    renderWithApp(<TokenSlipPage appointmentId="appt-1" />, { permissions: ["appointments.read"] });
    expect(await screen.findByLabelText("Token 7")).toBeInTheDocument();
    expect(screen.getByText("MRN-2026-000001")).toBeInTheDocument();
    expect(screen.getByText("Dr Meera Iyer")).toBeInTheDocument();
    expect(screen.getByText("OPD 2")).toBeInTheDocument();
    expect(screen.getByText("Walk-in")).toBeInTheDocument();
  });
});

describe("Print slip action", () => {
  it("is offered to the front desk unless the appointment is cancelled", () => {
    renderWithApp(<AppointmentsTable caption="Q" emptyMessage="None" appointments={[appointment(), appointment({ id: "appt-2", status: "CANCELLED" })]} />, { permissions: ["appointments.read", "appointments.book"] });
    const links = screen.getAllByRole("link", { name: /Print slip/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/appointments/appt-1/slip");
  });

  it("is not offered to a doctor, who cannot book", () => {
    renderWithApp(<AppointmentsTable caption="Q" emptyMessage="None" appointments={[appointment()]} />, { permissions: ["appointments.read", "appointments.consult"] });
    expect(screen.queryByRole("link", { name: /Print slip/ })).not.toBeInTheDocument();
  });
});
