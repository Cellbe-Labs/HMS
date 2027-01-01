import { screen, within } from "@testing-library/react";
import { todayIn } from "@/shared/lib/format";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { patientsApi } from "@/features/patients";
import { renderWithApp } from "@/shared/test/render";
import { emergencyApi } from "./api/emergency-api";
import { EmergencyBoardPage } from "./components/emergency-board-page";
import { EmergencyCasePage } from "./components/emergency-case-page";
import { NurseTasksPage } from "./components/nurse-tasks-page";
import { RegisterEmergencyPage } from "./components/register-emergency-page";
import { emergencyCase, emergencyNote, nurseTasks } from "./test-fixtures";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// The real BedPicker is tested in the beds feature; here a stand-in sets the bed id.
vi.mock("@/features/beds", () => ({
  BedPicker: ({ label, error, onChange }: { label: string; error?: string; onChange: (id: string) => void }) => (
    <div>
      <button type="button" onClick={() => onChange("bed-7")}>
        {label}: pick bed G-07
      </button>
      {error && <p>{error}</p>}
    </div>
  ),
}));
// The signed-in test user (renderWithApp) is Dr. Rao's login.
const ME = "00000000-0000-4000-8000-000000000001";
// The doctor picker is covered by its own test; here it is a plain select of two doctors.
vi.mock("@/features/staff", () => ({
  DoctorPicker: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose</option>
      <option value="00000000-0000-4000-8000-000000000001">Dr. Meera Rao</option>
      <option value="user-anil">Dr. Anil Shah</option>
    </select>
  ),
}));
vi.mock("@/features/settings", () => ({ DepartmentPicker: () => null }));

const erDoctor = ["emergency.read", "emergency.register", "emergency.triage", "emergency.notes.write", "emergency.disposition"];

describe("EmergencyBoardPage", () => {
  it("shows the triage number and name, and flags a patient past target in words", async () => {
    vi.spyOn(emergencyApi, "listCases").mockResolvedValue({ data: [emergencyCase()], meta: { page: 1, pageSize: 25, total: 1 } });
    vi.spyOn(emergencyApi, "summary").mockResolvedValue({ open: 1, waiting: 1, inTreatment: 0, overdue: 1 });
    renderWithApp(<EmergencyBoardPage />, { permissions: erDoctor });
    expect(await screen.findByText("Past target by 15 min")).toBeInTheDocument();
    expect(screen.getByText("Very urgent")).toBeInTheDocument();
    expect(screen.getByText("Details to complete")).toBeInTheDocument();
    expect(screen.getByText("1 patient past their target time")).toBeInTheDocument();
  });
});

describe("RegisterEmergencyPage", () => {
  it("registers an unconscious patient with a guessed age and a triage level", async () => {
    const create = vi.spyOn(emergencyApi, "createCase").mockResolvedValue(emergencyCase());
    renderWithApp(<RegisterEmergencyPage />, { permissions: ["emergency.register"] });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Age/), "40");
    await user.type(screen.getByLabelText(/Came with/), "Road accident, unconscious");
    await user.click(screen.getByRole("radio", { name: /Immediate/ }));
    await user.click(screen.getByRole("button", { name: "Register patient" }));
    await vi.waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        {
          patientId: null,
          newPatient: { firstName: null, lastName: null, gender: "UNKNOWN", ageYears: 40, phone: null },
          chiefComplaint: "Road accident, unconscious",
          triageLevel: 1,
          triageNotes: null,
        },
        expect.any(String),
      ),
    );
    expect(push).toHaveBeenCalledWith("/emergency/case-1");
  });
});

describe("EmergencyCasePage", () => {
  it("marks a note entered in error with a reason, keeping the note", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(emergencyCase());
    const mark = vi.spyOn(emergencyApi, "markNoteInError").mockResolvedValue(emergencyNote({ isEnteredInError: true }));
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: erDoctor });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Mark entered in error" }));
    const dialog = screen.getByRole("dialog", { name: "Mark note entered in error" });
    await user.type(within(dialog).getByLabelText(/Why it is wrong/), "Wrong patient");
    await user.click(within(dialog).getByRole("button", { name: "Mark in error" }));
    await vi.waitFor(() => expect(mark).toHaveBeenCalledWith("case-1", "note-1", { reason: "Wrong patient", version: 1 }, expect.any(String)));
  });

  it("needs how the patient left before discharging", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(emergencyCase({ status: "IN_TREATMENT", overdue: false }));
    const update = vi.spyOn(emergencyApi, "updateStatus").mockResolvedValue(emergencyCase({ status: "DISCHARGED" }));
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: erDoctor });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Discharge" }));
    const dialog = screen.getByRole("dialog", { name: "Discharge patient" });
    await user.click(within(dialog).getByRole("button", { name: "Discharge patient" }));
    expect(await within(dialog).findByText("Say how they left, like Sent home with advice")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/How they left/), "Sent home with advice");
    await user.click(within(dialog).getByRole("button", { name: "Discharge patient" }));
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("case-1", { status: "DISCHARGED", disposition: "Sent home with advice", dispositionNotes: null, outcome: null, diedAt: null, version: 2 }),
    );
  });

  it("records a death in Emergency with the outcome and time of death", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(emergencyCase({ status: "IN_TREATMENT", overdue: false }));
    const update = vi.spyOn(emergencyApi, "updateStatus").mockResolvedValue(emergencyCase({ status: "DISCHARGED" }));
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: erDoctor });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Discharge" }));
    const dialog = screen.getByRole("dialog", { name: "Discharge patient" });
    await user.selectOptions(within(dialog).getByLabelText(/Outcome/), "DIED");
    expect(within(dialog).getByText("The death is recorded on the patient")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/How they left/), "Declared dead");
    await user.click(within(dialog).getByRole("button", { name: "Discharge patient" }));
    await vi.waitFor(() =>
      expect(update).toHaveBeenCalledWith("case-1", expect.objectContaining({ status: "DISCHARGED", outcome: "DIED", diedAt: null, disposition: "Declared dead" })),
    );
  });

  it("shows notes entered in error crossed out, with the reason, and no actions without permission", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(
      emergencyCase({ notes: [emergencyNote({ isEnteredInError: true, errorReason: "Wrong patient", errorMarkedByName: "Dr Meera Iyer", errorMarkedAt: "2026-11-12T05:00:00.000Z" })] }),
    );
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: ["emergency.read"] });
    expect(await screen.findByText("Entered in error")).toBeInTheDocument();
    expect(screen.getByText(/Wrong patient/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discharge" })).not.toBeInTheDocument();
  });
});

describe("Complete details", () => {
  it("starts from the sex and phone already on the record, not Not known, and sends the version", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(emergencyCase());
    vi.spyOn(patientsApi, "get").mockResolvedValue({ id: "patient-1", firstName: "Unknown ER-000123", lastName: null, gender: "FEMALE", phone: "9876543210" } as never);
    const save = vi.spyOn(emergencyApi, "completeDetails").mockResolvedValue(emergencyCase({ detailsIncomplete: false }));
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: erDoctor });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Complete details" }));
    const dialog = screen.getByRole("dialog", { name: "Complete details" });
    await vi.waitFor(() => expect(within(dialog).getByLabelText(/Sex/)).toHaveValue("FEMALE"));
    expect(within(dialog).getByLabelText(/First name/)).toHaveValue("");
    await user.type(within(dialog).getByLabelText(/First name/), "Sunita");
    await user.click(within(dialog).getByRole("button", { name: "Save details" }));

    await vi.waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        "case-1",
        { firstName: "Sunita", lastName: null, gender: "FEMALE", dateOfBirth: undefined, ageYears: undefined, phone: "9876543210", version: 2 },
        expect.any(String),
      ),
    );
  });
});

describe("NurseTasksPage", () => {
  it("lists doses and vitals due by ward, with their state in words", async () => {
    vi.spyOn(emergencyApi, "nurseTasks").mockResolvedValue(nurseTasks);
    renderWithApp(<NurseTasksPage />, { permissions: ["nursing.tasks.read"] });
    const table = await screen.findByRole("table", { name: "Tasks on General ward" });
    expect(within(table).getByText(/Ceftriaxone 1 g/)).toBeInTheDocument();
    expect(within(table).getByText("Overdue")).toBeInTheDocument();
    expect(within(table).getByText("Due now")).toBeInTheDocument();
    expect(within(table).getByText("09:00")).toBeInTheDocument();
  });

  it("links a due dose and a due vital to the stay tab where the nurse records them", async () => {
    vi.spyOn(emergencyApi, "nurseTasks").mockResolvedValue(nurseTasks);
    renderWithApp(<NurseTasksPage />, { permissions: ["nursing.tasks.read"] });
    const table = await screen.findByRole("table", { name: "Tasks on General ward" });
    expect(within(table).getByRole("link", { name: /Ceftriaxone 1 g/ })).toHaveAttribute("href", "/ipd/adm-1?tab=medicines");
    expect(within(table).getByRole("link", { name: "Vitals" })).toHaveAttribute("href", "/ipd/adm-1?tab=vitals");
  });

  it("starts the Day filter on today in the hospital's time zone", async () => {
    vi.spyOn(emergencyApi, "nurseTasks").mockResolvedValue(nurseTasks);
    renderWithApp(<NurseTasksPage />, { permissions: ["nursing.tasks.read"] });
    await screen.findByRole("table", { name: "Tasks on General ward" });
    expect(screen.getByLabelText("Day")).toHaveValue(todayIn("Asia/Kolkata"));
  });
});

describe("Start treatment", () => {
  it("names the signed-in doctor, or another doctor chosen, as the treating doctor", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(emergencyCase({ status: "WAITING" }));
    const update = vi.spyOn(emergencyApi, "updateStatus").mockResolvedValue(emergencyCase({ status: "IN_TREATMENT" }));
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: erDoctor, roleKeys: ["doctor"] });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Start treatment" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText(/Treating doctor/)).toHaveValue(ME);
    await user.selectOptions(within(dialog).getByLabelText(/Treating doctor/), "user-anil");
    await user.click(within(dialog).getByRole("button", { name: "Start treatment" }));

    await vi.waitFor(() => expect(update).toHaveBeenCalledWith("case-1", expect.objectContaining({ status: "IN_TREATMENT", doctorId: "user-anil" })));
  });
});

describe("Admit from Emergency", () => {
  it("needs a bed from the picker, then admits with the doctor and bed", async () => {
    vi.spyOn(emergencyApi, "getCase").mockResolvedValue(emergencyCase({ status: "IN_TREATMENT", overdue: false }));
    const admit = vi.spyOn(emergencyApi, "admit").mockResolvedValue(emergencyCase({ status: "ADMITTED" }) as never);
    renderWithApp(<EmergencyCasePage caseId="case-1" />, { permissions: erDoctor });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Admit patient" }));
    const dialog = screen.getByRole("dialog", { name: "Admit patient" });
    await user.selectOptions(within(dialog).getByLabelText(/Admitting doctor/), ME);
    await user.click(within(dialog).getByRole("button", { name: "Admit patient" }));
    expect(await within(dialog).findByText("Choose a free bed")).toBeInTheDocument();
    expect(admit).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: /pick bed G-07/ }));
    await user.click(within(dialog).getByRole("button", { name: "Admit patient" }));
    await vi.waitFor(() => expect(admit).toHaveBeenCalledWith("case-1", expect.objectContaining({ admittingDoctorId: ME, bedId: "bed-7" }), expect.any(String)));
  });
});
