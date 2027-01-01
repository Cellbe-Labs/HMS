import { describe, expect, it } from "vitest";
import { defaultStart } from "./schedule-page";

describe("defaultStart", () => {
  const tz = "Asia/Kolkata";
  it("uses the next half hour when the day is today and 09:00 has passed", () => {
    expect(defaultStart("2027-01-01", tz, new Date("2027-01-01T16:20:00Z"))).toBe("2027-01-01T22:00"); // 21:50 in Kolkata
    expect(defaultStart("2027-01-01", tz, new Date("2027-01-01T10:05:00Z"))).toBe("2027-01-01T16:00"); // 15:35
  });
  it("uses 09:00 on another day or before 09:00", () => {
    expect(defaultStart("2027-01-02", tz, new Date("2027-01-01T16:20:00Z"))).toBe("2027-01-02T09:00");
    expect(defaultStart("2027-01-01", tz, new Date("2027-01-01T01:00:00Z"))).toBe("2027-01-01T09:00"); // 06:30
  });
});
