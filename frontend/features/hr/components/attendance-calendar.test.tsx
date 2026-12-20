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
  attendance: null,
  leaveType: null,
  ...extra,
});

const data: HrMonthAttendance = {
  staffId: "staff-1",
  staffName: "Asha Nurse",
  month: "2026-12",
  days: [
    day("2026-12-01", "PRESENT", {
      attendance: { id: "a1", staffId: "staff-1", workDate: "2026-12-01", checkInAt: "2026-12-01T03:30:00Z", checkOutAt: "2026-12-01T11:30:00Z", source: "SELF", note: null, checkInLocation: null, checkOutLocation: null, version: 1 },
    }),
    day("2026-12-02", "HALF_DAY"),
    day("2026-12-03", "ABSENT", { shifts: ["Morning"] }),
    day("2026-12-04", "LEAVE", { leaveType: "Casual leave" }),
  ],
  summary: { present: 1, halfDay: 1, absent: 1, onLeave: 1, off: 27 },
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

  it("tints each day in its status colour, keeps the word, and marks today", () => {
    const withOff = { ...data, days: [...data.days, day("2026-12-05", "OFF", { shifts: ["Morning"] })] };
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-05" timeZone="Asia/Kolkata" data={withOff} loading={false} />);
    const cell = (name: RegExp) => screen.getByRole("button", { name }).closest("td")!;
    expect(cell(/^1 Dec 2026, Present/)).toHaveClass("bg-success-soft", "border-t-success");
    expect(cell(/^2 Dec 2026, Half day/)).toHaveClass("bg-warning-soft", "border-t-warning");
    expect(cell(/^3 Dec 2026, Absent/)).toHaveClass("bg-critical-soft", "border-t-critical");
    expect(cell(/^4 Dec 2026, On leave/)).toHaveClass("bg-info-soft", "border-t-info");
    expect(cell(/^5 Dec 2026, Off, today/)).toHaveClass("bg-surface-sunken", "outline-primary");
    expect(cell(/^6 Dec 2026, No duty/)).not.toHaveClass("border-t-4");
  });

  it("lists every status in the legend with its colour", () => {
    renderWithApp(<AttendanceCalendar month="2026-12" onMonthChange={() => {}} today="2026-12-06" timeZone="Asia/Kolkata" data={data} loading={false} />);
    const items = within(screen.getByRole("list", { name: "Month summary" })).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["Present1", "Half day1", "Absent1", "On leave1", "Off27", "Today"]);
    expect(items.map((i) => i.dataset.tone)).toEqual(["success", "warning", "critical", "info", "neutral", undefined]);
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
