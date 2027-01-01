import { describe, expect, it } from "vitest";
import type { DoctorDay } from "../types";
import { sortDoctors } from "./book-appointment-page";

const doc = (id: string, presence: DoctorDay["presence"]) => ({ id, presence }) as DoctorDay;

describe("sortDoctors", () => {
  it("lists doctors who are in first, then not-in-yet or left, then unavailable, OPD over last", () => {
    const list = [doc("over", "PRESENT"), doc("notin", "NOT_IN_YET"), doc("off", "PRESENT"), doc("in", "PRESENT"), doc("left", "LEFT")];
    const reason = (d: DoctorDay) => (d.id === "over" ? "OPD over" : d.id === "off" ? "On leave" : null);
    expect(sortDoctors(list, reason).map((d) => d.id)).toEqual(["in", "notin", "left", "off", "over"]);
  });
});
