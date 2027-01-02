import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { staffApi } from "../api/staff-api";
import type { StaffProfile } from "../types";
import { MyStaffProfile } from "./my-staff-profile";

const base: StaffProfile = {
  id: "staff-1",
  version: 1,
  fullName: "Meera Iyer",
  staffType: "DOCTOR",
  staffCode: "EMP-0042",
  designation: "Consultant",
  departmentId: "dep-1",
  department: { id: "dep-1", name: "Cardiology" },
  specialty: "Cardiology",
  qualifications: "MBBS, MD",
  registrationNumber: "MMC-12345",
  sex: null,
  hprId: "71123456789012",
  phone: null,
  email: null,
  userId: "user-1",
  joinedOn: "2024-04-01",
  isActive: true,
  user: null,
  fees: [{ visitType: "NEW", feeMinor: 50000 }],
  schedule: [{ id: "sch-1", dayOfWeek: 1, startTime: "09:00", endTime: "13:00", slotMinutes: 15, room: "OPD 3" }],
  upcomingLeave: [],
};

describe("MyStaffProfile", () => {
  it("shows a doctor their registration, fees and OPD schedule, without edit buttons", async () => {
    vi.spyOn(staffApi, "mine").mockResolvedValue(base);
    renderWithApp(<MyStaffProfile />, { permissions: ["staff.manage", "staff.schedules.manage"] });

    expect(await screen.findByText("MMC-12345")).toBeInTheDocument();
    expect(screen.getByText("Medical council reg. no.")).toBeInTheDocument();
    expect(screen.getByText("ABDM HPR ID")).toBeInTheDocument();
    expect(screen.getByText("Specialty")).toBeInTheDocument();
    expect(screen.getByText("OPD 3", { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit|add leave/i })).not.toBeInTheDocument();
  });

  it("shows a nurse nursing registration but no doctor-only details", async () => {
    vi.spyOn(staffApi, "mine").mockResolvedValue({ ...base, staffType: "NURSE", specialty: null, hprId: null, fees: [], schedule: [] });
    renderWithApp(<MyStaffProfile />);

    expect(await screen.findByText("Nursing council reg. no.")).toBeInTheDocument();
    expect(screen.queryByText("ABDM HPR ID")).not.toBeInTheDocument();
    expect(screen.queryByText("Specialty")).not.toBeInTheDocument();
    expect(screen.queryByText(/consultation fee/i)).not.toBeInTheDocument();
  });

  it("shows administrative staff no clinical registration", async () => {
    vi.spyOn(staffApi, "mine").mockResolvedValue({ ...base, staffType: "ADMINISTRATIVE", fees: [], schedule: [] });
    renderWithApp(<MyStaffProfile />);

    expect(await screen.findByText("Administrative")).toBeInTheDocument();
    expect(screen.queryByText(/reg\. no\./)).not.toBeInTheDocument();
    expect(screen.queryByText("Qualifications")).not.toBeInTheDocument();
  });

  it("says so when the login has no staff profile", async () => {
    vi.spyOn(staffApi, "mine").mockResolvedValue(null);
    renderWithApp(<MyStaffProfile />);
    expect(await screen.findByText(/not linked to a staff profile/i)).toBeInTheDocument();
  });
});
