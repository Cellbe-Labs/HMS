import { describe, expect, it } from "vitest";
import { greetingName } from "./home-hero";

describe("greetingName", () => {
  it("keeps a doctor's title and full name", () => {
    expect(greetingName("Dr. Rajesh Sharma")).toBe("Dr. Rajesh Sharma");
    expect(greetingName("Dr Meera Iyer")).toBe("Dr Meera Iyer");
  });
  it("keeps a nurse title too, and never greets a title alone", () => {
    expect(greetingName("Sister Anita Desai")).toBe("Sister Anita Desai");
    expect(greetingName("Dr.")).toBe("");
    expect(greetingName("Sister")).toBe("");
  });
  it("uses the first name for everyone else", () => {
    expect(greetingName("Asha Rao")).toBe("Asha");
    expect(greetingName("")).toBe("");
  });
});
