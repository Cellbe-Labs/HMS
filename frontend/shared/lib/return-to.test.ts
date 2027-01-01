import { afterEach, describe, expect, it } from "vitest";
import { returnToFromLocation } from "./return-to";

const at = (search: string) => window.history.replaceState({}, "", `/x${search}`);

describe("returnToFromLocation", () => {
  afterEach(() => at(""));
  it("uses a path inside the app", () => {
    at("?returnTo=/ipd/adm-1%3Ftab%3Dresults");
    expect(returnToFromLocation("/lab")).toBe("/ipd/adm-1?tab=results");
  });
  it("falls back for missing or outside addresses", () => {
    expect(returnToFromLocation("/lab")).toBe("/lab");
    at("?returnTo=//evil.com");
    expect(returnToFromLocation("/lab")).toBe("/lab");
    at("?returnTo=https://evil.com");
    expect(returnToFromLocation("/lab")).toBe("/lab");
  });
});
