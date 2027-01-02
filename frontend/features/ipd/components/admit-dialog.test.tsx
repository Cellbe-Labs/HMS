import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { bedsApi } from "@/features/beds";
import { patientsApi } from "@/features/patients";
import { renderWithApp } from "@/shared/test/render";
import { ipdApi } from "../api/ipd-api";
import { admission } from "../test-fixtures";
import { AdmitDialog } from "./admit-dialog";

const DOCTOR_USER = "0193f7c2-6a1e-7b3d-9c4f-2e8a5d1b7c91";
const bedRow = { bedType: "GENERAL", status: "FREE", wardFloor: "1st Floor", isActive: true } as const;
const BEDS = [
  { ...bedRow, id: "bed-1", code: "G-01", wardId: "w-1", wardName: "General", wardGender: null, roomId: "r-1", roomName: "Room 1" },
  { ...bedRow, id: "bed-2", code: "M-01", wardId: "w-2", wardName: "Male ward", wardGender: "MALE" as const, roomId: "r-2", roomName: "Room 2" },
];
// The doctor picker is covered by its own test; here it is a plain select of one doctor.
vi.mock("@/features/staff", () => ({
  DoctorPicker: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose</option>
      <option value={DOCTOR_USER}>Dr. Meera Rao</option>
    </select>
  ),
}));

function setup() {
  vi.spyOn(bedsApi, "listBeds").mockResolvedValue({ data: BEDS });
  vi.spyOn(patientsApi, "search").mockResolvedValue({
    data: [{ id: "pat-1", mrn: "MRN-0001", fullName: "Asha Patel", phone: "9876543210" }],
    page: 1,
    pageSize: 8,
    total: 1,
  } as never);
  // The picked patient is a woman.
  vi.spyOn(patientsApi, "get").mockResolvedValue({ id: "pat-1", mrn: "MRN-0001", fullName: "Asha Patel", gender: "FEMALE" } as never);
  const onAdmitted = vi.fn();
  renderWithApp(<AdmitDialog open onClose={vi.fn()} onAdmitted={onAdmitted} />, { permissions: ["ipd.admit", "patients.read", "staff.read"] });
  return { user: userEvent.setup(), onAdmitted };
}

describe("AdmitDialog", () => {
  it("lets only beds in wards that take the patient's gender be chosen", async () => {
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: /Room 2/ }));
    expect(screen.getByRole("radio", { name: /M-01/ })).toBeEnabled();
    await user.type(screen.getByLabelText("Find the patient"), "Asha");
    await vi.waitFor(() => expect(patientsApi.search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" })));
    await user.click(await screen.findByRole("button", { name: /Asha Patel/ }));
    await vi.waitFor(() => expect(screen.getByRole("radio", { name: /M-01.*Other gender ward/ })).toBeDisabled());
  });

  it("goes patient, floor, room, bed, then details", async () => {
    vi.spyOn(bedsApi, "listBeds").mockResolvedValue({ data: [...BEDS, { ...BEDS[0], id: "bed-3", code: "T-01", wardFloor: "2nd Floor", roomId: "r-3", roomName: "Room 3" }] });
    vi.spyOn(bedsApi, "listFloors").mockResolvedValue({ data: [] });
    vi.spyOn(patientsApi, "search").mockResolvedValue({ data: [{ id: "pat-1", mrn: "MRN-0001", fullName: "Asha Patel", phone: "9876543210" }], page: 1, pageSize: 8, total: 1 } as never);
    vi.spyOn(patientsApi, "get").mockResolvedValue({ id: "pat-1", mrn: "MRN-0001", fullName: "Asha Patel", gender: "FEMALE" } as never);
    renderWithApp(<AdmitDialog open onClose={vi.fn()} onAdmitted={vi.fn()} />, { permissions: ["ipd.admit", "patients.read"] });
    const user = userEvent.setup();
    const steps = screen.getByRole("list", { name: "Admission steps" });
    expect(steps.querySelector("[aria-current=step]")).toHaveTextContent("Patient");
    await user.type(screen.getByLabelText("Find the patient"), "Asha");
    await vi.waitFor(() => expect(patientsApi.search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" })));
    await user.click(await screen.findByRole("button", { name: /Asha Patel/ }));
    expect(steps.querySelector("[aria-current=step]")).toHaveTextContent("Floor");
    await user.click(screen.getByRole("button", { name: /1st Floor.*free/ }));
    expect(steps.querySelector("[aria-current=step]")).toHaveTextContent("Room");
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    await user.click(screen.getByRole("radio", { name: /G-01/ }));
    expect(steps.querySelector("[aria-current=step]")).toHaveTextContent("Details");
    expect(screen.getByLabelText(/Admitted on/)).not.toHaveValue("");
  });

  it("opens on the room of a bed chosen on the bed board", async () => {
    vi.spyOn(bedsApi, "listBeds").mockResolvedValue({ data: BEDS });
    vi.spyOn(bedsApi, "listFloors").mockResolvedValue({ data: [] });
    renderWithApp(<AdmitDialog open onClose={vi.fn()} onAdmitted={vi.fn()} initialBedId="bed-1" />, { permissions: ["ipd.admit"] });
    expect(await screen.findByRole("radio", { name: /G-01.*Chosen/ })).toHaveAttribute("aria-checked", "true");
  });

  it("needs a patient, doctor, bed and reason", async () => {
    const { user } = setup();
    const admit = vi.spyOn(ipdApi, "admit");

    await user.click(screen.getByRole("button", { name: "Admit patient" }));

    expect(await screen.findByText("Choose the patient")).toBeInTheDocument();
    expect(screen.getByText("Choose the admitting doctor")).toBeInTheDocument();
    expect(screen.getByText("Choose a free bed")).toBeInTheDocument();
    expect(screen.getByText("Give the reason for admission")).toBeInTheDocument();
    expect(admit).not.toHaveBeenCalled();
  });

  it("admits the picked patient with the doctor's user id and the deposit in paise", async () => {
    const { user, onAdmitted } = setup();
    const admit = vi.spyOn(ipdApi, "admit").mockResolvedValue({ data: admission() });

    await user.type(screen.getByLabelText("Find the patient"), "Asha");
    await vi.waitFor(() => expect(patientsApi.search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" })));
    await user.click(await screen.findByRole("button", { name: /Asha Patel/ }));
    await user.selectOptions(screen.getByLabelText(/Admitting doctor/), DOCTOR_USER);
    await user.click(screen.getByRole("button", { name: /Room 1/ }));
    await user.click(screen.getByRole("radio", { name: /G-01/ }));
    await user.type(screen.getByLabelText(/Reason for admission/), "Pneumonia");
    await user.type(screen.getByLabelText(/Advance deposit/), "5000");
    await user.selectOptions(screen.getByLabelText(/Deposit paid by/), "UPI");
    await user.click(screen.getByRole("button", { name: "Admit patient" }));

    expect(admit).toHaveBeenCalledWith(
      {
        patientId: "pat-1",
        admittingDoctorId: DOCTOR_USER,
        bedId: "bed-1",
        reason: "Pneumonia",
        admittedAt: expect.stringMatching(/Z$/),
        source: "DIRECT",
        depositMinor: 500000,
        depositMode: "UPI",
        sourceVisitId: null,
      },
      expect.any(String),
    );
    expect(onAdmitted).toHaveBeenCalled();
  });
});
