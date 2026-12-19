import { describe, expect, it } from "vitest";
import { packageSchema, type PackageFormInput } from "./package-schemas";

const form = (overrides: Partial<PackageFormInput> = {}): PackageFormInput => ({
  code: "ndel",
  name: "Normal delivery",
  price: "25000",
  taxName: "",
  taxPercent: "",
  validityDays: "3",
  exclusions: "",
  isActive: true,
  services: [{ serviceId: "svc-1", name: "Labour room", quantity: "1" }],
  ...overrides,
});

describe("packageSchema", () => {
  it("turns the form into the API body in paise and basis points", () => {
    expect(packageSchema.parse(form({ taxPercent: "5", taxName: "GST 5%" }))).toEqual({
      code: "NDEL",
      name: "Normal delivery",
      priceMinor: 2_500_000,
      taxName: "GST 5%",
      taxRateBasisPoints: 500,
      validityDays: 3,
      exclusions: null,
      isActive: true,
      services: [{ serviceId: "svc-1", quantity: 1 }],
    });
  });

  it("sends no tax name without a tax", () => {
    expect(packageSchema.parse(form({ taxName: "GST" }))).toMatchObject({ taxName: null, taxRateBasisPoints: 0 });
  });

  it("refuses a bad price, validity, quantity and a service listed twice", () => {
    expect(packageSchema.safeParse(form({ price: "abc" })).success).toBe(false);
    expect(packageSchema.safeParse(form({ validityDays: "0" })).success).toBe(false);
    expect(packageSchema.safeParse(form({ services: [{ serviceId: "svc-1", name: "x", quantity: "0" }] })).success).toBe(false);
    const twice = [{ serviceId: "svc-1", name: "x", quantity: "1" }, { serviceId: "svc-1", name: "x", quantity: "2" }];
    expect(packageSchema.safeParse(form({ services: twice })).success).toBe(false);
  });
});
