import { describe, expect, it } from "vitest";
import { passExpired } from "./types";

describe("passExpired", () => {
  const now = Date.parse("2026-12-10T10:00:00Z");
  it("flags a live pass past its end time", () => {
    expect(passExpired({ status: "ISSUED", validUntil: "2026-12-10T09:00:00Z" }, now)).toBe(true);
    expect(passExpired({ status: "CHECKED_IN", validUntil: "2026-12-10T11:00:00Z" }, now)).toBe(false);
  });
  it("leaves closed passes to their own status", () => {
    expect(passExpired({ status: "CHECKED_OUT", validUntil: "2026-12-10T09:00:00Z" }, now)).toBe(false);
  });
});
