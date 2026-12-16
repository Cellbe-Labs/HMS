import { describe, expect, it } from "vitest";
import { departmentSchema, serviceSchema } from "./settings-schemas";

describe("departmentSchema", () => {
  const dept = { code: "card", name: "Cardiology", kind: "CLINICAL", floor: "", wing: "", opdTimings: "", phone: "" };

  it("sends empty directory details as null", () => {
    expect(departmentSchema.parse(dept)).toMatchObject({ code: "CARD", floor: null, wing: null, opdTimings: null, phone: null });
  });

  it("keeps filled directory details and rejects a phone with letters", () => {
    expect(departmentSchema.parse({ ...dept, floor: " 2nd floor ", opdTimings: "Mon-Sat 09:00-17:00", phone: "080 2345 6789" })).toMatchObject({
      floor: "2nd floor",
      opdTimings: "Mon-Sat 09:00-17:00",
      phone: "080 2345 6789",
    });
    expect(departmentSchema.safeParse({ ...dept, phone: "call desk" }).success).toBe(false);
  });
});

const form = { code: "ECG", name: "ECG", category: "PROCEDURE", departmentId: "", taxId: "", hsnSac: "", price: "300" };

describe("serviceSchema", () => {
  it("sends the price in paise and empty choices as null", () => {
    expect(serviceSchema.parse(form)).toMatchObject({ price: 30000, departmentId: null, taxId: null, hsnSac: null });
  });

  it("takes an HSN/SAC code of 4 to 8 digits", () => {
    expect(serviceSchema.parse({ ...form, hsnSac: " 999312 " }).hsnSac).toBe("999312");
    expect(serviceSchema.safeParse({ ...form, hsnSac: "123" }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...form, hsnSac: "99A312" }).success).toBe(false);
  });
});
