import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { patientsApi } from "@/features/patients";
import { renderWithApp } from "@/shared/test/render";
import { frontdeskApi } from "../api/frontdesk-api";
import type { DoctorDay, PatientLocation } from "../types";
import { EnquiryPage } from "./enquiry-page";

vi.mock("@/features/appointments", () => ({ DoctorPresencePill: ({ presence }: { presence: string }) => <span>{presence === "PRESENT" ? "In" : presence}</span> }));

const permissions = ["frontdesk.enquiry.read", "patients.read"];

function doctor(overrides: Partial<DoctorDay> = {}): DoctorDay {
  return {
    id: "doc-1",
    fullName: "Dr Meera Iyer",
    specialty: "General medicine",
    department: { id: "dept-1", name: "General medicine" },
    onLeave: false,
    presence: "PRESENT",
    sessions: [{ start: "09:00", end: "13:00", slotMinutes: 15, room: "OPD 2" }],
    slots: 16,
    booked: 4,
    walkIns: 0,
    ...overrides,
  };
}

const location: PatientLocation = {
  patient: { id: "patient-1", mrn: "MRN-2026-000001", fullName: "Asha Rao", gender: "FEMALE" },
  deceased: false,
  admission: {
    admissionId: "adm-1",
    admissionNumber: "IP-2026-0001",
    wardName: "General Ward",
    roomName: "Room 4",
    bedCode: "GW-12",
    doctorName: "Dr Meera Iyer",
    admittedAt: "2026-12-18T05:00:00Z",
  },
  emergency: null,
  appointments: [],
};

describe("EnquiryPage", () => {
  beforeEach(() => {
    vi.spyOn(frontdeskApi, "summary").mockResolvedValue({ freeBeds: 3, totalBeds: 10, visitorsInside: 2, doctorsToday: 1, doctorsIn: 1 });
    vi.spyOn(frontdeskApi, "beds").mockResolvedValue({
      wards: [
        { wardId: "w1", wardName: "General Ward", free: 3, occupied: 5, reserved: 0, cleaning: 0, total: 8 },
        { wardId: "w2", wardName: "ICU", free: 0, occupied: 2, reserved: 0, cleaning: 0, total: 2 },
      ],
      totals: { free: 3, total: 10 },
    });
    vi.spyOn(frontdeskApi, "doctors").mockResolvedValue({
      date: "2026-12-20",
      doctors: [
        doctor(),
        doctor({ id: "doc-2", fullName: "Dr Arjun Nair", specialty: "Orthopaedics", department: { id: "dept-2", name: "Orthopaedics" }, presence: "NOT_IN_YET" }),
        doctor({ id: "doc-3", fullName: "Dr Kavya Rao", department: { id: "dept-1", name: "General medicine" }, onLeave: true, presence: "ON_LEAVE", sessions: [] }),
      ],
    });
  });

  it("links the visitors card only for staff who manage visitor passes", async () => {
    const { unmount } = renderWithApp(<EnquiryPage />, { permissions });
    expect(await screen.findByText("Visitors inside")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Visitors inside/ })).not.toBeInTheDocument();
    unmount();

    renderWithApp(<EnquiryPage />, { permissions: [...permissions, "frontdesk.visitors.manage"] });
    expect(await screen.findByRole("link", { name: /Visitors inside/ })).toHaveAttribute("href", "/frontdesk/visitors");
  });

  it("finds a patient on the server and shows ward, room and bed", async () => {
    const search = vi.spyOn(patientsApi, "search").mockResolvedValue({
      data: [{ id: "patient-1", mrn: "MRN-2026-000001", fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", dobIsEstimated: false, phone: "9876543210", city: "Pune", category: "GENERAL", createdAt: "" }],
      meta: { page: 1, pageSize: 8, total: 1 },
    } as never);
    const lookup = vi.spyOn(frontdeskApi, "patientLocation").mockResolvedValue(location);
    const user = userEvent.setup();
    renderWithApp(<EnquiryPage />, { permissions: [...permissions, "frontdesk.visitors.manage"] });

    await user.type(screen.getByRole("searchbox", { name: "Find the patient" }), "Asha");
    await user.click(await screen.findByRole("button", { name: /Asha Rao/ }));
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" }));

    const admitted = await screen.findByRole("region", { name: "Admitted" });
    expect(lookup).toHaveBeenCalledWith("patient-1");
    expect(within(admitted).getByText("General Ward")).toBeInTheDocument();
    expect(within(admitted).getByText("Room 4")).toBeInTheDocument();
    expect(within(admitted).getByText("GW-12")).toBeInTheDocument();
    expect(within(admitted).getByText(/Under Dr Meera Iyer/)).toBeInTheDocument();
    expect(within(admitted).getByRole("link", { name: /Issue visitor pass/ })).toHaveAttribute("href", "/frontdesk/visitors?patient=patient-1");

    await user.click(screen.getByRole("button", { name: /Find another patient/ }));
    expect(screen.getByRole("searchbox", { name: "Find the patient" })).toBeInTheDocument();
  });

  it("says so when no patient matches", async () => {
    vi.spyOn(patientsApi, "search").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 8, total: 0 } } as never);
    const user = userEvent.setup();
    renderWithApp(<EnquiryPage />, { permissions });
    await user.type(screen.getByRole("searchbox", { name: "Find the patient" }), "Zzz");
    expect(await screen.findByText("No patient matches")).toBeInTheDocument();
  });

  it("groups doctors by department with a status word and filters them", async () => {
    const user = userEvent.setup();
    renderWithApp(<EnquiryPage />, { permissions });

    const general = await screen.findByRole("region", { name: "General medicine" });
    expect(within(general).getByText("Dr Meera Iyer")).toBeInTheDocument();
    expect(within(general).getByText("In")).toBeInTheDocument();
    expect(within(general).getByText("09:00–13:00")).toBeInTheDocument();
    expect(within(general).getByText("Room OPD 2")).toBeInTheDocument();
    expect(within(general).getByText("On leave")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Orthopaedics" })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Department"), "Orthopaedics");
    expect(screen.queryByRole("region", { name: "General medicine" })).not.toBeInTheDocument();
    expect(screen.getByText("Dr Arjun Nair")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Doctor or speciality"), "Meera");
    expect(screen.getByText(/No doctor matches/)).toBeInTheDocument();
  });

  it("narrows the doctors to those in now", async () => {
    renderWithApp(<EnquiryPage />, { permissions });
    const toggle = await screen.findByRole("button", { name: /In now only/ });
    await userEvent.setup().click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Dr Meera Iyer")).toBeInTheDocument();
    expect(screen.queryByText("Dr Arjun Nair")).not.toBeInTheDocument();
  });

  it("shows free beds per ward and marks a full ward", async () => {
    renderWithApp(<EnquiryPage />, { permissions });
    const wards = await screen.findByRole("list", { name: "Beds by ward" });
    const items = within(wards).getAllByRole("listitem");
    expect(within(items[0]).getByText("Beds free")).toBeInTheDocument();
    expect(within(items[0]).getByText("free of 8")).toBeInTheDocument();
    expect(within(items[1]).getByText("Full")).toBeInTheDocument();
  });
});
