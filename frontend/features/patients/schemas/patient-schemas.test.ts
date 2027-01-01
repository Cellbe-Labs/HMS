import { describe, expect, it } from "vitest";
import { emptyPatientDetails, patientDetailsSchema } from "./patient-schemas";

const base = { ...emptyPatientDetails, firstName: "Asha", gender: "FEMALE" as const, dateOfBirth: "1990-01-01", phone: "9876543210" };

describe("patientDetailsSchema", () => {
  it("keeps the email within the API's 160 characters", () => {
    expect(patientDetailsSchema.safeParse(base).success).toBe(true);
    expect(patientDetailsSchema.safeParse({ ...base, email: `${"a".repeat(150)}@example.org` }).success).toBe(false);
  });

  it("reports the date of birth together with the other required fields on an empty form", () => {
    const result = patientDetailsSchema.safeParse(emptyPatientDetails);
    expect(result.success).toBe(false);
    const paths = new Set(result.error!.issues.map((i) => i.path[0]));
    expect(paths).toEqual(new Set(["firstName", "gender", "phone", "dateOfBirth"]));
  });
});
