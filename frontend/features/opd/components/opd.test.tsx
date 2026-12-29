import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { patientsApi, type Patient } from "@/features/patients";
import { staffApi } from "@/features/staff";
import { renderWithApp } from "@/shared/test/render";
import { opdApi } from "../api/opd-api";
import {
  FIXTURE_COMPLETED_VISIT,
  FIXTURE_OPD_COMPLETED_SUMMARY,
  FIXTURE_OPD_SUMMARY,
  FIXTURE_OPD_VISIT,
} from "../test-fixtures";
import { ConsultStartPage } from "./consult-start-page";
import { OpdVisitsPage } from "./opd-visits-page";
import { VisitDetailPage } from "./visit-detail-page";

const mockPatient: Patient = {
  id: "pat-1",
  version: 1,
  mrn: "MRN-0001",
  firstName: "Aarav",
  middleName: null,
  lastName: "Sharma",
  fullName: "Aarav Sharma",
  gender: "MALE",
  dateOfBirth: "1990-05-15",
  dobIsEstimated: false,
  phone: "9876543210",
  alternatePhone: null,
  email: null,
  addressLine1: "12 MG Road",
  addressLine2: null,
  city: "Bengaluru",
  state: "Karnataka",
  postalCode: "560001",
  idProof: null,
  emergencyContact: null,
  emergencyContact2: null,
  guardian: null,
  maritalStatus: null,
  occupation: null,
  nationality: null,
  preferredLanguage: null,
  referredBy: null,
  staffNote: null,
  bloodGroup: "O_POS",
  noKnownAllergies: true,
  allergies: [],
  conditions: [],
  surgeries: [],
  category: "GENERAL",
  categoryCardNumber: null,
  corporateName: null,
  abha: null,
  hasPhoto: false,
  insurance: null,
  deceasedAt: null,
  latestVitals: null,
  createdAt: "2026-10-01T10:00:00Z",
  updatedAt: "2026-10-01T10:00:00Z",
};

describe("OpdVisitsPage", () => {
  it("lists OPD visits and allows making a draft bill for completed visits", async () => {
    vi.spyOn(opdApi, "list").mockResolvedValue({
      data: [FIXTURE_OPD_SUMMARY, FIXTURE_OPD_COMPLETED_SUMMARY],
      meta: { page: 1, pageSize: 25, total: 2 },
    });
    const makeBillSpy = vi.spyOn(opdApi, "makeBill").mockResolvedValue({ billId: "bill-99" });

    const user = userEvent.setup();
    renderWithApp(<OpdVisitsPage />, {
      permissions: ["opd.visits.list", "opd.read", "opd.visits.bill"],
    });

    expect(await screen.findByRole("heading", { name: "OPD visits" })).toBeInTheDocument();
    // Each visit opens from its date; visit numbers are not shown in the list.
    await vi.waitFor(() =>
      expect(document.querySelector('a[href="/opd/visits/visit-1"]')).not.toBeNull(),
    );
    expect(document.querySelector('a[href="/opd/visits/visit-2"]')).not.toBeNull();
    expect(screen.queryByText("OPD-2026-0001")).not.toBeInTheDocument();

    const makeBillBtn = screen.getByRole("button", { name: "Make bill" });
    await user.click(makeBillBtn);

    expect(makeBillSpy).toHaveBeenCalledWith("visit-2", 2, expect.any(String));
  });
});

describe("OpdVisitsPage doctor default", () => {
  const empty = { data: [], meta: { page: 1, pageSize: 25, total: 0 } };

  it("opens a consulting doctor's list on their own visits", async () => {
    vi.spyOn(staffApi, "byUser").mockResolvedValue({ id: "staff-rajesh" } as never);
    const list = vi.spyOn(opdApi, "list").mockResolvedValue(empty);
    renderWithApp(<OpdVisitsPage />, { permissions: ["opd.visits.list", "opd.read", "opd.consult"] });
    await vi.waitFor(() => expect(list).toHaveBeenCalledWith(expect.objectContaining({ doctorId: "staff-rajesh" })));
  });

  it("shows everyone's visits to billing staff", async () => {
    const byUser = vi.spyOn(staffApi, "byUser").mockResolvedValue({ id: "staff-x" } as never);
    const list = vi.spyOn(opdApi, "list").mockResolvedValue(empty);
    renderWithApp(<OpdVisitsPage />, { permissions: ["opd.visits.list", "opd.read", "opd.consult", "opd.visits.bill"] });
    await vi.waitFor(() => expect(list).toHaveBeenCalled());
    expect(list).not.toHaveBeenCalledWith(expect.objectContaining({ doctorId: expect.anything() }));
    expect(byUser).not.toHaveBeenCalled();
  });
});

describe("VisitDetailPage", () => {
  it("renders consultation form and saves changes", async () => {
    vi.spyOn(opdApi, "get").mockResolvedValue(FIXTURE_OPD_VISIT);
    vi.spyOn(patientsApi, "get").mockResolvedValue(mockPatient);
    const saveSpy = vi.spyOn(opdApi, "save").mockResolvedValue({
      ...FIXTURE_OPD_VISIT,
      complaints: "Updated complaints text",
      version: 2,
    });

    const user = userEvent.setup();
    renderWithApp(<VisitDetailPage visitId="visit-1" />, {
      permissions: ["opd.read", "opd.consult", "patients.read"],
    });

    expect(await screen.findByRole("heading", { name: "OPD-2026-0001" })).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Acute Bronchitis")).toBeInTheDocument();

    const complaintsInput = screen.getByLabelText(/Chief complaints/);
    await user.clear(complaintsInput);
    await user.type(complaintsInput, "Updated complaints text");

    const saveDraftBtn = screen.getByRole("button", { name: "Save draft" });
    await user.click(saveDraftBtn);

    await vi.waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        "visit-1",
        expect.objectContaining({
          complaints: "Updated complaints text",
          diagnosis: "Acute Bronchitis",
          version: 1,
        }),
      );
    });
  });

  it("requires diagnosis before finishing visit and locks consultation upon completion", async () => {
    vi.spyOn(opdApi, "get").mockResolvedValue({
      ...FIXTURE_OPD_VISIT,
      diagnosis: null,
    });
    vi.spyOn(patientsApi, "get").mockResolvedValue(mockPatient);
    const completeSpy = vi.spyOn(opdApi, "complete");

    const user = userEvent.setup();
    renderWithApp(<VisitDetailPage visitId="visit-1" />, {
      permissions: ["opd.read", "opd.consult", "patients.read"],
    });

    expect(await screen.findByRole("heading", { name: "OPD-2026-0001" })).toBeInTheDocument();

    // Attempt to finish without diagnosis
    const finishBtn = screen.getAllByRole("button", { name: /Finish visit/i })[0];
    await user.click(finishBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", { name: /Finish and lock/i });
    await user.click(confirmBtn);

    expect(
      await screen.findByText("Diagnosis is required before finishing the visit."),
    ).toBeInTheDocument();
    expect(completeSpy).not.toHaveBeenCalled();
  });

  it("shows read-only view when visit is completed", async () => {
    vi.spyOn(opdApi, "get").mockResolvedValue(FIXTURE_COMPLETED_VISIT);
    vi.spyOn(patientsApi, "get").mockResolvedValue(mockPatient);

    renderWithApp(<VisitDetailPage visitId="visit-2" />, {
      permissions: ["opd.read", "patients.read"],
    });

    expect(await screen.findByRole("heading", { name: "OPD-2026-0002" })).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Print prescription/i })).toBeInTheDocument();

    // Edit controls are not shown
    expect(screen.queryByRole("button", { name: "Save draft" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Finish visit/i })).not.toBeInTheDocument();
  });

  it("alerts in real time when a prescribed medicine matches a patient drug allergy and applies prescription templates", async () => {
    vi.spyOn(opdApi, "get").mockResolvedValue({ ...FIXTURE_OPD_VISIT, medicines: [] });
    vi.spyOn(patientsApi, "get").mockResolvedValue({
      ...mockPatient,
      noKnownAllergies: false,
      allergies: [
        {
          id: "all-1",
          kind: "DRUG",
          allergen: "Amoxicillin",
          reaction: "Rash",
          severity: "SEVERE",
        },
      ],
    });
    vi.spyOn(opdApi, "listTemplates").mockResolvedValue([
      {
        id: "tpl-1",
        name: "Bacterial URI",
        diagnosis: "Bacterial pharyngitis",
        icd10Code: "J02.9",
        advice: "Warm salt gargles",
        isShared: true,
        doctorId: "doc-1",
        createdAt: "2026-11-01T10:00:00Z",
        medicines: [
          {
            medicine: "Amoxicillin 500 mg",
            dose: "500 mg",
            frequency: "1-0-1",
            duration: "5 days",
            instructions: null,
          },
        ],
      },
    ]);

    const user = userEvent.setup();
    renderWithApp(<VisitDetailPage visitId="visit-1" />, {
      permissions: ["opd.read", "opd.consult", "patients.read"],
    });

    const tplSelect = await screen.findByLabelText("Prescription template");
    await user.selectOptions(tplSelect, "tpl-1");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Allergy warning on prescribed medicine")).toBeInTheDocument();
    expect(screen.getByText(/Matches allergy: Amoxicillin/)).toBeInTheDocument();
  });
});

describe("View bill link", () => {
  it("shows View bill only with billing.read", async () => {
    vi.spyOn(opdApi, "get").mockResolvedValue({ ...FIXTURE_COMPLETED_VISIT, billId: "bill-1" });
    vi.spyOn(patientsApi, "get").mockResolvedValue(mockPatient);
    const { unmount } = renderWithApp(<VisitDetailPage visitId="visit-2" />, {
      permissions: ["opd.read", "patients.read"],
    });
    expect(await screen.findByRole("link", { name: /Print prescription/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View bill" })).not.toBeInTheDocument();
    unmount();

    renderWithApp(<VisitDetailPage visitId="visit-2" />, {
      permissions: ["opd.read", "patients.read", "billing.read"],
    });
    expect(await screen.findByRole("link", { name: "View bill" })).toHaveAttribute(
      "href",
      "/billing/bill-1",
    );
  });
});

describe("ConsultStartPage", () => {
  it("starts visit and navigates to the visit record", async () => {
    const startSpy = vi.spyOn(opdApi, "start").mockResolvedValue(FIXTURE_OPD_VISIT);

    renderWithApp(<ConsultStartPage appointmentId="appt-1" />, {
      permissions: ["opd.consult"],
    });

    await vi.waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith("appt-1", expect.any(String));
    });
  });
});
