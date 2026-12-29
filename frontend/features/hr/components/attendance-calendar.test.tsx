import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import type { HrMonthAttendance } from "../types";
import { AttendanceCalendar, monthWeeks, shiftMonth } from "./attendance-calendar";

const day = (date: string, status: HrMonthAttendance["days"][number]["status"], extra: Partial<HrMonthAttendance["days"][number]> = {}) => ({
  date,
  status,
  shifts: [],
  workedMinutes: null,
  attendance: null,
  leaveType: null,
  correction: null,
  ...extra,
});

const data: HrMonthAttendance = {
  staffId: "staff-1",
  staffName: "Asha Nurse",
  month: "2026-12",
  days: [
    day("2026-12-01", "PRESENT", {
      workedMinutes: 480,
      attendance: { id: "a1", staffId: "staff-1", workDate: "2026-12-01", checkInAt: "2026-12-01T03:30:00Z", checkOutAt: "2026-12-01T11:30:00Z", source: "SELF", note: null, correctionId: null, checkInLocation: null, checkOutLocation: null, version: 1 },
    }),
    day("2026-12-02", "HALF_DAY"),
    day("2026-12-03", "ABSENT", { shifts: ["Morning"] }),
    day("2026-12-04", "LEAVE", { leaveType: "Casual leave" }),
  ],
  summary: { present: 1, onDuty: 0, halfDay: 1, absent: 1, onLeave: 1, off: 27, totalWorkedMinutes: 480 },
};

describe("monthWeeks and shiftMonth", () => {
  it("lays a month out in Sunday-first weeks", () => {
    const weeks = monthWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
    expect(weeks[0]).toEqual([null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it("moves across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});

describe("AttendanceCalendar", () => {
  it("shows each day's status in the grid, with times and leave type", () => {
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    const grid = screen.getByRole("table", { name: /Attendance for December 2026/ });
    expect(within(grid).getByText("Present")).toBeInTheDocument();
    expect(within(grid).getByText("Half day")).toBeInTheDocument();
    expect(within(grid).getByText("Absent")).toBeInTheDocument();
    expect(within(grid).getByText("Casual leave")).toBeInTheDocument();
    expect(within(grid).getByText("09:00–17:00")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Month summary" })).toHaveTextContent("Half day1");
  });

  it("puts each day on its status colour, keeps the word, and rings today", () => {
    const withOff = { ...data, days: [...data.days, day("2026-12-05", "OFF", { shifts: ["Morning"] })] };
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-05" timeZone="Asia/Kolkata" data={withOff} loading={false} />);
    const cell = (name: RegExp) => screen.getByRole("button", { name });
    expect(cell(/^1 Dec 2026, Present/)).toHaveClass("bg-success-soft");
    expect(cell(/^1 Dec 2026, Present/)).toHaveTextContent("P");
    expect(cell(/^2 Dec 2026, Half day/)).toHaveClass("bg-warning-soft");
    expect(cell(/^3 Dec 2026, Absent/)).toHaveClass("bg-critical-soft");
    expect(cell(/^4 Dec 2026, On leave/)).toHaveClass("bg-info-soft");
    expect(cell(/^5 Dec 2026, Off, today/)).toHaveClass("bg-surface-sunken", "ring-primary");
    expect(cell(/^6 Dec 2026, No duty/)).not.toHaveClass("bg-surface-sunken");
    expect(cell(/^6 Dec 2026, No duty/)).not.toHaveClass("ring-primary");
  });

  it("counts the month in summary tiles, each with a word and its colour", () => {
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    const items = within(screen.getByRole("list", { name: "Month summary" })).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["Present1", "Half day1", "Absent1", "On leave1", "On duty0"]);
    expect(items.map((i) => i.dataset.tone)).toEqual(["success", "warning", "critical", "info", "primary"]);
  });

  it("spells out every status mark in the legend, with today and a waiting request", () => {
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    const items = within(screen.getByRole("list", { name: "Legend" })).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["PPresent", "ODOn duty", "HHalf day", "AAbsent", "LOn leave", "OOff", "Today", "Request pending"]);
  });

  it("moves to the previous and next month", async () => {
    const user = userEvent.setup();
    const onMonthChange = vi.fn();
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={onMonthChange} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    await user.click(screen.getByRole("button", { name: "Next month" }));
    expect(onMonthChange).toHaveBeenCalledWith("2027-01");
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    expect(onMonthChange).toHaveBeenCalledWith("2026-11");
  });
});

describe("AttendanceCalendar day details", () => {
  it("opens a day's check-in, check-out and hours when clicked", async () => {
    const user = userEvent.setup();
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    await user.click(screen.getByRole("button", { name: /1 Dec 2026, Present/ }));
    const details = screen.getByRole("region", { name: "Details for 1 Dec 2026" });
    expect(details).toHaveTextContent("Checked in09:00");
    expect(details).toHaveTextContent("Checked out17:00");
    expect(details).toHaveTextContent("Worked8 h 00 min");
  });

  it("shows where a GPS check-in and check-out were done from, in words and mono figures", async () => {
    const loc = (distanceMeters: number, accuracyMeters: number) => ({ latitude: 18.52, longitude: 73.85, accuracyMeters, distanceMeters, ip: "10.0.0.5", userAgent: "Phone" });
    const gps: HrMonthAttendance = {
      ...data,
      days: [
        day("2026-12-01", "PRESENT", {
          attendance: { ...data.days[0]!.attendance!, checkInLocation: loc(42, 12.4), checkOutLocation: loc(180, 30) },
        }),
      ],
    };
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={gps} loading={false} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /1 Dec 2026, Present/ }));
    const details = screen.getByRole("region", { name: "Details for 1 Dec 2026" });
    expect(details).toHaveTextContent("Checked in fromInside hospital (GPS)42 m away, ±12 m");
    expect(details).toHaveTextContent("Checked out fromInside hospital (GPS)180 m away, ±30 m");
  });

  it("says when a self check-in has no location recorded", async () => {
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /1 Dec 2026, Present/ }));
    expect(screen.getByRole("region", { name: "Details for 1 Dec 2026" })).toHaveTextContent("Checked in fromNo location recorded");
  });
});

describe("AttendanceCalendar on duty and corrections", () => {
  it("shows a regularised day as On duty in its own tone, and a pending request in words", () => {
    const d: HrMonthAttendance = {
      ...data,
      days: [
        day("2026-12-01", "ON_DUTY", { attendance: { ...data.days[0]!.attendance!, source: "REGULARISED", correctionId: "c1" }, correction: { id: "c1", kind: "ON_DUTY", status: "APPROVED" } }),
        day("2026-12-03", "ABSENT", { shifts: ["Morning"], correction: { id: "c2", kind: "MISSED_PUNCH", status: "PENDING" } }),
      ],
    };
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={d} loading={false} />);
    expect(screen.getByRole("button", { name: /^1 Dec 2026, On duty/ })).toHaveClass("bg-primary-soft");
    expect(screen.getByRole("button", { name: "3 Dec 2026, Absent, request pending" })).toHaveTextContent("Request pending");
  });

  it("offers a correction request from an absent day, not from a present one", async () => {
    const onRequest = vi.fn();
    const user = userEvent.setup();
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} onRequestCorrection={onRequest} />);
    await user.click(screen.getByRole("button", { name: /1 Dec 2026, Present/ }));
    expect(screen.queryByRole("button", { name: "Request on duty / correction" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /3 Dec 2026, Absent/ }));
    await user.click(screen.getByRole("button", { name: "Request on duty / correction" }));
    expect(onRequest).toHaveBeenCalledWith("2026-12-03");
  });
});
