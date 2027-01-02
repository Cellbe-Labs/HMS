import { describe, expect, it } from "vitest";
import { holdCountdown } from "./types";

describe("holdCountdown", () => {
  const now = Date.parse("2026-12-10T10:00:00Z");
  it("counts down in days, hours and minutes", () => {
    expect(holdCountdown("2026-12-12T12:00:00Z", now)).toEqual({ text: "2 d 2 h left", soon: false });
    expect(holdCountdown("2026-12-10T13:05:00Z", now)).toEqual({ text: "3 h 05 min left", soon: false });
    expect(holdCountdown("2026-12-10T10:45:00Z", now)).toEqual({ text: "45 min left", soon: true });
  });
  it("says when the hold has ended", () => {
    expect(holdCountdown("2026-12-10T09:59:00Z", now)).toEqual({ text: "Hold has ended", soon: true });
  });
});
