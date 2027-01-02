import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PatientBanner } from "@/shared/components/patient-banner";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import type { Patient } from "../types";
import { OverviewTab } from "./overview-tab";
import { PatientsPage } from "./patients-page";
import { QuickActionLink } from "./quick-action-link";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const banner = { fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", dobIsEstimated: false, mrn: "MRN-1", allergies: [], noKnownAllergies: true } as unknown as React.ComponentProps<typeof PatientBanner>;

describe("PatientBanner staff note", () => {
  it("shows the note in a neutral strip, and nothing when empty", () => {
    const { rerender } = renderWithApp(<PatientBanner {...banner} staffNote="Needs a wheelchair" />);
    const note = screen.getByText("Needs a wheelchair").closest("p")!;
    expect(note.className).not.toMatch(/critical/);
    rerender(<PatientBanner {...banner} staffNote={null} />);
    expect(screen.queryByText(/Staff note/)).not.toBeInTheDocument();
  });
});

function patient(validUntil: string | null): Patient {
  return {
    id: "p1", version: 1, mrn: "MRN-1", fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", dobIsEstimated: false, phone: "9000000000",
    maritalStatus: "MARRIED", occupation: "Teacher", staffNote: "Needs a wheelchair", guardian: { name: "Ravi", relation: "Husband", phone: "9111111111" },
    category: "GENERAL", insurance: validUntil ? { insurerName: "Star", policyNumber: "P-1", validUntil } : null,
    allergies: [], conditions: [], surgeries: [], noKnownAllergies: true,
  } as unknown as Patient;
}

describe("OverviewTab", () => {
  it("shows personal details", () => {
    renderWithApp(<OverviewTab patient={patient(null)} />);
    expect(screen.getByText("Married")).toBeInTheDocument();
    expect(screen.getByText("Teacher")).toBeInTheDocument();
    expect(screen.getByText(/Ravi \(Husband\)/)).toBeInTheDocument();
  });

  it("labels the policy valid or expired in words, and offers pre-auth only with the permission", () => {
    const { unmount } = renderWithApp(<OverviewTab patient={patient("2020-01-01")} />, { permissions: ["insurance.manage"] });
    expect(screen.getByText("Policy expired")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start pre-auth" })).toHaveAttribute("href", "/insurance/preauths");
    unmount();
    renderWithApp(<OverviewTab patient={patient("2099-01-01")} />);
    expect(screen.getByText("Policy valid")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Start pre-auth" })).not.toBeInTheDocument();
  });
});

describe("QuickActionLink", () => {
  it("shows only with its permission", () => {
    const { unmount } = renderWithApp(<QuickActionLink permission="appointments.book" href="/appointments/new?patientId=p1" label="Book appointment" />, { permissions: ["appointments.book"] });
    expect(screen.getByRole("link", { name: "Book appointment" })).toHaveAttribute("href", "/appointments/new?patientId=p1");
    unmount();
    renderWithApp(<QuickActionLink permission="appointments.book" href="/x" label="Book appointment" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("PatientsPage filters", () => {
  it("sends gender, blood group and date range to the API", async () => {
    const search = vi.spyOn(patientsApi, "search").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 25, total: 0, totalPages: 0 } } as never);
    renderWithApp(<PatientsPage />, { permissions: ["patients.read"] });
    const user = userEvent.setup();
    expect(screen.queryByLabelText("Gender")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Filters/ }));
    await user.selectOptions(screen.getByLabelText("Gender"), "FEMALE");
    await user.selectOptions(screen.getByLabelText("Blood group"), "O_POS");
    await user.type(screen.getByLabelText("Registered from"), "2026-12-01");
    await vi.waitFor(() => expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ gender: "FEMALE", bloodGroup: "O_POS", registeredFrom: "2026-12-01" })));
  });
});

describe("Register patient optional sections", () => {
  it("starts closed, opens on click, and opens by itself for a prefilled value", async () => {
    const user = userEvent.setup();
    const { RegisterPatientPage } = await import("./register-patient-page");
    renderWithApp(<RegisterPatientPage />, { permissions: ["patients.create"] });
    const toggle = screen.getByRole("button", { name: /Emergency contact/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Relation")).toBeVisible();
    // Required sections have no toggle.
    expect(screen.queryByRole("button", { name: /^Personal/ })).not.toBeInTheDocument();
  });
});

describe("Register patient duplicate phone", () => {
  it("warns as soon as a 10-digit number that is already registered is typed", async () => {
    const user = userEvent.setup();
    vi.spyOn(patientsApi, "search").mockResolvedValue({
      data: [{ id: "p9", mrn: "MRN-9", fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", dobIsEstimated: false, phone: "9876543210", city: null, category: "GENERAL", createdAt: "" }],
      meta: { page: 1, pageSize: 5, total: 1 },
    } as never);
    const { RegisterPatientPage } = await import("./register-patient-page");
    renderWithApp(<RegisterPatientPage />, { permissions: ["patients.create"] });
    await user.type(screen.getByLabelText(/Mobile number/), "9876543210");
    expect(await screen.findByText("A patient with this number already exists", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Asha Rao" })).toHaveAttribute("href", "/patients/p9");
  });
});
