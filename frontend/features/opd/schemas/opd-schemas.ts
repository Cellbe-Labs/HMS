import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);

const icd10Field = z
  .string()
  .trim()
  .max(16, "Keep the ICD-10 code under 16 characters")
  .transform((value) => (value ? value.toUpperCase() : null))
  .refine(
    (value) => value === null || /^[A-TV-Z][0-9][0-9A-Z](?:\.[0-9A-Z]{1,4})?$/.test(value),
    "Enter a valid ICD-10 code, e.g. J06.9 or I10",
  );

export const COMMON_ICD10_CODES: readonly { code: string; description: string }[] = [
  { code: "J06.9", description: "Acute upper respiratory infection, unspecified" },
  { code: "J00", description: "Acute nasopharyngitis (common cold)" },
  { code: "J20.9", description: "Acute bronchitis, unspecified" },
  { code: "J18.9", description: "Pneumonia, unspecified organism" },
  { code: "J45.9", description: "Asthma, unspecified" },
  { code: "I10", description: "Essential (primary) hypertension" },
  { code: "E11.9", description: "Type 2 diabetes mellitus without complications" },
  { code: "E78.5", description: "Hyperlipidemia, unspecified" },
  { code: "K29.7", description: "Gastritis, unspecified" },
  { code: "A09", description: "Infectious gastroenteritis and colitis, unspecified" },
  { code: "R50.9", description: "Fever, unspecified" },
  { code: "R51", description: "Headache" },
  { code: "G43.9", description: "Migraine, unspecified" },
  { code: "M54.5", description: "Low back pain" },
  { code: "N39.0", description: "Urinary tract infection, site not specified" },
  { code: "B34.9", description: "Viral infection, unspecified" },
  { code: "L30.9", description: "Dermatitis, unspecified" },
];

export const medicineRowSchema = z.object({
  medicine: z.string().trim().min(1, "Enter the medicine name").max(120),
  dose: z.string().trim().min(1, "Enter the dose (e.g. 500 mg)").max(60),
  frequency: z.string().trim().min(1, "Enter how often (e.g. 1-0-1)").max(60),
  duration: z.string().trim().min(1, "Enter for how long (e.g. 5 days)").max(60),
  instructions: optionalText(200),
});

export const orderRowSchema = z.object({
  serviceId: z.string().min(1, "Choose a test or investigation"),
  code: z.string(),
  name: z.string(),
  category: z.string(),
  note: optionalText(200),
});

export const consultationSchema = z
  .object({
    complaints: optionalText(4000),
    examination: optionalText(4000),
    diagnosis: optionalText(1000),
    icd10Code: icd10Field,
    icd10Description: optionalText(255),
    advice: optionalText(2000),
    followUpDate: z
      .string()
      .trim()
      .transform((val) => val || null),
    admissionAdvised: z.boolean(),
    admissionReason: optionalText(500),
    referredToDoctorId: optionalText(64),
    referredToDepartmentId: optionalText(64),
    referralNote: optionalText(1000),
    medicines: z.array(medicineRowSchema).max(50),
    orders: z.array(orderRowSchema).max(50),
  })
  .superRefine((data, ctx) => {
    if (data.admissionAdvised && !data.admissionReason) {
      ctx.addIssue({
        code: "custom",
        path: ["admissionReason"],
        message: "Give the reason for advising admission",
      });
    }
  });

export type ConsultationFormInput = z.input<typeof consultationSchema>;
export type ConsultationFormValues = z.output<typeof consultationSchema>;
export type MedicineRowInput = z.input<typeof medicineRowSchema>;
export type OrderRowInput = z.input<typeof orderRowSchema>;

export interface UpdateOpdVisitBody {
  complaints: string | null;
  examination: string | null;
  diagnosis: string | null;
  icd10Code: string | null;
  icd10Description: string | null;
  advice: string | null;
  followUpDate: string | null;
  admissionAdvised: boolean;
  admissionReason: string | null;
  referredToDoctorId: string | null;
  referredToDepartmentId: string | null;
  referralNote: string | null;
  medicines: {
    medicine: string;
    dose: string;
    frequency: string;
    duration: string;
    instructions: string | null;
  }[];
  orders: {
    serviceId: string;
    note: string | null;
  }[];
  version: number;
}

export function consultationFormToBody(
  values: ConsultationFormValues,
  version: number,
): UpdateOpdVisitBody {
  return {
    complaints: values.complaints,
    examination: values.examination,
    diagnosis: values.diagnosis,
    icd10Code: values.icd10Code,
    icd10Description: values.icd10Description,
    advice: values.advice,
    followUpDate: values.followUpDate,
    admissionAdvised: values.admissionAdvised,
    admissionReason: values.admissionReason,
    referredToDoctorId: values.referredToDoctorId,
    referredToDepartmentId: values.referredToDepartmentId,
    referralNote: values.referralNote,
    medicines: values.medicines.map((m) => ({
      medicine: m.medicine,
      dose: m.dose,
      frequency: m.frequency,
      duration: m.duration,
      instructions: m.instructions,
    })),
    orders: values.orders.map((o) => ({
      serviceId: o.serviceId,
      note: o.note,
    })),
    version,
  };
}

export const opdTemplateSchema = z.object({
  name: z.string().trim().min(1, "Enter a template name").max(120),
  isShared: z.boolean(),
});
