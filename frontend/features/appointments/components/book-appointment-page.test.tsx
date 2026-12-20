import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { patientsApi } from "@/features/patients";
import { todayIn } from "@/shared/lib/format";
import { renderWithApp } from "@/shared/test/render";
import { appointmentsApi } from "../api/appointments-api";
import { appointment, doctorDay, doctorSlots } from "../test-fixtures";
import { BookAppointmentPage } from "./book-appointment-page";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/features/staff", () => ({
  useStaffMember: (id: string) => ({
    data: id ? { id, fees: [{ visitType: "NEW", feeMinor: 50000 }, { visitType: "FOLLOW_UP", feeMinor: 30000 }] } : undefined,
  }),
}));

const permissions = ["appointments.book", "patients.read", "staff.read"];

function setup(doctors = [doctorDay(), doctorDay({ id: "doc-2", fullName: "Dr Arjun Nair", department: { id: "dept-2", name: "Orthopaedics" }, onLeave: true })]) {
  vi.spyOn(appointmentsApi, "listDoctors").mockResolvedValue(doctors);
  vi.spyOn(appointmentsApi, "getSlots").mockResolvedValue(doctorSlots());
  vi.spyOn(patientsApi, "search").mockResolvedValue({
    data: [{ id: "patient-1", mrn: "MRN-2026-000001", fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", dobIsEstimated: false, phone: "9876543210", city: null, category: "GENERAL", createdAt: "" }],
    meta: { page: 1, pageSize: 8, total: 1 },
  } as never);
  const book = vi.spyOn(appointmentsApi, "book").mockResolvedValue(appointment());
  renderWithApp(<BookAppointmentPage />, { permissions });
  return { book, user: userEvent.setup() };
}

async function pickPatient(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("searchbox", { name: "Find the patient" }), "Asha");
  await user.click(await screen.findByRole("button", { name: /Asha Rao/ }));
}

describe("BookAppointmentPage", () => {
  beforeEach(() => push.mockReset());

  it("books patient, doctor and slot with the same body as before", async () => {
    const { book, user } = setup();
    const summary = screen.getByRole("complementary", { name: "Booking summary" });
    expect(within(summary).getByRole("button", { name: "Book visit" })).toBeDisabled();
    await pickPatient(user);
    expect(screen.getByRole("heading", { name: "Doctor" })).toHaveFocus();
    await user.click(await screen.findByRole("button", { name: /Dr Meera Iyer/ }));
    await user.click(await screen.findByRole("button", { name: /^09:15/ }));
    expect(await within(summary).findByText("Asha Rao")).toBeInTheDocument();
    expect(await within(summary).findByText("₹500.00")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Follow-up/ }));
    expect(await within(summary).findByText("₹300.00")).toBeInTheDocument();
    await user.click(within(summary).getByRole("button", { name: "Book visit" }));
    await vi.waitFor(() =>
      expect(book).toHaveBeenCalledWith(
        {
          patientId: "patient-1",
          doctorId: "doc-1",
          date: todayIn("Asia/Kolkata"),
          time: "09:15",
          kind: "SCHEDULED",
          visitType: "FOLLOW_UP",
          reason: null,
          note: null,
          channel: "FRONT_DESK",
          mode: "IN_PERSON",
          videoLink: null,
          notifyPatient: true,
        },
        expect.any(String),
      ),
    );
    expect(push).toHaveBeenCalledWith("/appointments?date=2026-11-02");
  });

  it("keeps doctors on leave and booked or past slots from being chosen, with a reason", async () => {
    const { user } = setup();
    const onLeave = await screen.findByRole("button", { name: /Dr Arjun Nair/ });
    expect(onLeave).toBeDisabled();
    expect(onLeave).toHaveTextContent("On leave");
    await user.click(screen.getByRole("button", { name: /Dr Meera Iyer/ }));
    const taken = await screen.findByRole("button", { name: /^09:00/ });
    expect(taken).toBeDisabled();
    expect(taken).toHaveTextContent("Booked");
    expect(screen.getByRole("group", { name: "Morning" })).toBeInTheDocument();
  });

  it("warns when the doctor has not checked in yet, but still books", async () => {
    const { book, user } = setup([doctorDay({ presence: "NOT_IN_YET" })]);
    await pickPatient(user);
    await user.click(await screen.findByRole("button", { name: /Dr Meera Iyer/ }));
    expect(screen.getByText("Dr Meera Iyer is not in yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Walk-in now" }));
    await user.click(screen.getByRole("button", { name: "Add to queue" }));
    await vi.waitFor(() => expect(book).toHaveBeenCalledWith(expect.objectContaining({ kind: "WALK_IN", time: null, channel: "WALK_IN", doctorId: "doc-1" }), expect.any(String)));
  });

  it("does not book a doctor whose OPD has ended", async () => {
    setup([doctorDay({ sessionStatus: "ENDED" })]);
    const doctor = await screen.findByRole("button", { name: /Dr Meera Iyer/ });
    expect(doctor).toBeDisabled();
    expect(doctor).toHaveTextContent("OPD ended for today");
  });
});
