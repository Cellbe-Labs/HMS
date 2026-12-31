import { describe, expect, it } from "vitest";
import { departmentSchema, hospitalSchema, serviceSchema } from "./settings-schemas";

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

describe("hospitalSchema location", () => {
  const hospital = {
    name: "City Hospital", legalName: "", addressLine1: "1 MG Road", addressLine2: "", city: "Pune", state: "MH", postalCode: "411001",
    country: "in", phone: "9876543210", email: "", website: "", taxNumber: "", registrationNumber: "", hfrId: "", drugLicenceNumber: "",
    timezone: "Asia/Kolkata", currency: "inr", sessionIdleMinutes: "15", latitude: "", longitude: "", geofenceRadiusMeters: "300",
  };

  it("sends an empty location as null and parses typed coordinates as numbers", () => {
    expect(hospitalSchema.parse(hospital)).toMatchObject({ latitude: null, longitude: null, geofenceRadiusMeters: 300 });
    expect(hospitalSchema.parse({ ...hospital, latitude: " 18.5204 ", longitude: "73.8567" })).toMatchObject({ latitude: 18.5204, longitude: 73.8567 });
  });

  it("needs both coordinates, in range, and a sensible radius", () => {
    expect(hospitalSchema.safeParse({ ...hospital, latitude: "18.52" }).success).toBe(false);
    expect(hospitalSchema.safeParse({ ...hospital, latitude: "95", longitude: "73.8" }).success).toBe(false);
    expect(hospitalSchema.safeParse({ ...hospital, latitude: "north", longitude: "73.8" }).success).toBe(false);
    expect(hospitalSchema.safeParse({ ...hospital, geofenceRadiusMeters: "10" }).success).toBe(false);
  });
});
