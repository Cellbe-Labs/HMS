import { screen, waitFor, within } from "@testing-library/react";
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

const permissions = ["appointments.book", "appointments.read", "patients.read", "staff.read", "billing.bills.create"];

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
  await vi.waitFor(() => expect(patientsApi.search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" })));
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
    const collect = vi.spyOn(appointmentsApi, "collectFee").mockResolvedValue({ billId: "bill-9" } as never);
    await userEvent.click(await screen.findByRole("button", { name: "Collect ₹300.00" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/billing/bill-9"));
    expect(collect).toHaveBeenCalledWith("appt-1", expect.any(String));
    expect(screen.getByRole("link", { name: "Print slip" })).toHaveAttribute("href", "/appointments/appt-1/slip");
  });

  it("marks doctors on leave with a reason, and keeps booked or past slots from being chosen", async () => {
    const { user } = setup();
    const onLeave = await screen.findByRole("button", { name: /Dr Arjun Nair/ });
    expect(onLeave).toHaveTextContent("On leave");
    await user.click(screen.getByRole("button", { name: /Dr Meera Iyer/ }));
    const taken = await screen.findByRole("button", { name: /^09:00/ });
    expect(taken).toBeDisabled();
    expect(taken).toHaveTextContent("Booked");
    expect(screen.getByRole("group", { name: "Morning" })).toBeInTheDocument();
  });

  it("warns when the doctor has not checked in yet, but still books", async () => {
    const { book, user } = setup([doctorDay({ presence: "NOT_IN_YET", sessions: [{ start: "00:00", end: "23:59", slotMinutes: 15, room: "OPD 2" }] })]);
    await pickPatient(user);
    await user.click(await screen.findByRole("button", { name: /Dr Meera Iyer/ }));
    expect(screen.getByText("Dr Meera Iyer is not in yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Walk-in now" }));
    await user.click(screen.getByRole("button", { name: "Add to queue" }));
    await vi.waitFor(() => expect(book).toHaveBeenCalledWith(expect.objectContaining({ kind: "WALK_IN", time: null, channel: "WALK_IN", doctorId: "doc-1" }), expect.any(String)));
  });

  it("does not add a walk-in once the doctor's OPD hours are over", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-02T12:30:00Z")); // 18:00 in India, OPD was 09:00 to 10:00
    try {
      const { book, user } = setup([doctorDay({ presence: "NOT_IN_YET" })]);
      await pickPatient(user);
      await user.click(await screen.findByRole("button", { name: /Dr Meera Iyer/ }));
      await user.click(screen.getByRole("button", { name: "Walk-in now" }));
      expect(screen.getByRole("button", { name: "Add to queue" })).toBeDisabled();
      expect(screen.getAllByText(/OPD is over for today/).length).toBeGreaterThan(0);
      expect(screen.queryByText("Dr Meera Iyer is not in yet")).not.toBeInTheDocument();
      expect(book).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists doctors still seeing patients first and labels those whose OPD is over", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-02T12:30:00Z")); // 18:00 in India
    try {
      const open = doctorDay({ id: "doc-3", fullName: "Dr Zoya Khan", sessions: [{ start: "09:00", end: "20:00", slotMinutes: 15, room: "OPD 1" }] });
      const { user } = setup([doctorDay(), open]);
      await pickPatient(user);
      const list = await screen.findByRole("list", { name: "Doctors" });
      const items = within(list).getAllByRole("listitem");
      expect(items[0]).toHaveTextContent("Dr Zoya Khan");
      expect(items[1]).toHaveTextContent("Dr Meera Iyer");
      expect(items[1]).toHaveTextContent("OPD over");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not book a doctor whose OPD has ended for that day", async () => {
    const { user } = setup([doctorDay({ sessionStatus: "ENDED" })]);
    await pickPatient(user);
    const doctor = await screen.findByRole("button", { name: /Dr Meera Iyer/ });
    expect(doctor).toHaveTextContent("OPD ended for today");
    await user.click(doctor);
    expect(screen.getByRole("button", { name: "Book visit" })).toBeDisabled();
  });

  it("lets a doctor not working today be chosen, then booked on a later day", async () => {
    const off = doctorDay({ sessions: [] });
    const { book, user } = setup([off]);
    await pickPatient(user);
    const doctor = await screen.findByRole("button", { name: /Dr Meera Iyer/ });
    expect(doctor).toHaveTextContent("Not working this day");
    await user.click(doctor);
    expect(screen.getByText(/Choose another day below/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book visit" })).toBeDisabled();
    vi.mocked(appointmentsApi.listDoctors).mockResolvedValue([doctorDay()]);
    const days = within(screen.getByRole("group", { name: "Day" })).getAllByRole("button");
    await user.click(days[1]!);
    await user.click(await screen.findByRole("button", { name: /^09:15/ }));
    await user.click(screen.getByRole("button", { name: "Book visit" }));
    await vi.waitFor(() => expect(book).toHaveBeenCalledWith(expect.objectContaining({ doctorId: "doc-1" }), expect.any(String)));
  });
});
