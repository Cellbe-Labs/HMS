import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import type { Patient } from "../types";
import { PatientProfilePage } from "./patient-profile-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const patient = {
  id: "p1", version: 1, mrn: "MRN-1", fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", dobIsEstimated: false, phone: "9000000000",
  category: "GENERAL", insurance: null, deceasedAt: null, bloodGroup: null, staffNote: null, hasPhoto: false,
  allergies: [], conditions: [], surgeries: [], noKnownAllergies: true, latestVitals: null,
} as unknown as Patient;

// The record page adds the Imaging and Blood tabs like this; each shows only with its permission.
const tabs = [
  { key: "imaging", label: "Imaging", permission: "radiology.read", content: <p>Imaging list</p> },
  { key: "blood", label: "Blood", permission: "bloodbank.read", content: <p>Blood list</p> },
];

describe("PatientProfilePage extra tabs", () => {
  it("shows Imaging and Blood to roles that may read them", async () => {
    vi.spyOn(patientsApi, "get").mockResolvedValue(patient);
    renderWithApp(<PatientProfilePage patientId="p1" extraTabs={tabs} />, { permissions: ["patients.read", "radiology.read", "bloodbank.read"] });
    expect(await screen.findByRole("tab", { name: "Imaging" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Blood" })).toBeInTheDocument();
  });

  it("hides them without the permission", async () => {
    vi.spyOn(patientsApi, "get").mockResolvedValue(patient);
    renderWithApp(<PatientProfilePage patientId="p1" extraTabs={tabs} />, { permissions: ["patients.read", "radiology.read"] });
    expect(await screen.findByRole("tab", { name: "Imaging" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Blood" })).not.toBeInTheDocument();
  });
});
