import { z } from "zod";

// Form schema for booking. The doctor and slot are chosen by clicking, so they arrive as plain
// values; the rest is typed.

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);

export const videoLinkField = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "Enter the full https:// link")
  .transform((v) => v || null);

export const videoLinkSchema = z.object({
  videoLink: videoLinkField,
});

export const bookingSchema = z
  .object({
    kind: z.enum(["SCHEDULED", "WALK_IN"]),
    date: z.string().min(1, "Choose a day"),
    doctorId: z.string().min(1, "Choose a doctor"),
    time: z.string(),
    visitType: z.enum(["NEW", "FOLLOW_UP"]),
    reason: optional(300),
    note: optional(500),
    channel: z.enum(["FRONT_DESK", "WALK_IN", "PHONE", "ONLINE", "WHATSAPP"]),
    mode: z.enum(["IN_PERSON", "TELECONSULT"]),
    videoLink: videoLinkField,
    notifyPatient: z.boolean(),
  })
  .superRefine((form, ctx) => {
    if (form.kind === "WALK_IN" && form.mode === "TELECONSULT")
      ctx.addIssue({ code: "custom", path: ["mode"], message: "A walk-in is here in person" });
    if (form.kind === "SCHEDULED" && !form.time)
      ctx.addIssue({ code: "custom", path: ["time"], message: "Choose a time" });
  });

export type BookingFormInput = z.input<typeof bookingSchema>;
export type BookingFormValues = z.output<typeof bookingSchema>;

export interface BookingBody {
  // A supervisor adding a walk-in after OPD hours says why.
  afterHoursReason?: string;
  // A registered patient, or (phone booking) the caller's name and phone.
  patientId?: string;
  guestName?: string;
  guestPhone?: string;
  // Left out only on a phone booking: the desk assigns a doctor on arrival.
  doctorId?: string;
  date: string;
  time: string | null;
  kind: "SCHEDULED" | "WALK_IN";
  visitType: "NEW" | "FOLLOW_UP";
  reason: string | null;
  note: string | null;
  channel: "FRONT_DESK" | "WALK_IN" | "PHONE" | "ONLINE" | "WHATSAPP";
  mode: "IN_PERSON" | "TELECONSULT";
  videoLink: string | null;
  notifyPatient: boolean;
}

export const guestSchema = z.object({
  guestName: z.string().trim().min(2, "Enter the caller's name").max(120),
  guestPhone: z.string().trim().min(1, "Enter the caller's phone number"),
});

export function bookingToBody(
  values: BookingFormValues,
  who: string | { guestName: string; guestPhone: string },
): BookingBody {
  const walkIn = values.kind === "WALK_IN";
  return {
    ...values,
    ...(typeof who === "string" ? { patientId: who } : who),
    time: walkIn ? null : values.time,
    channel: walkIn ? "WALK_IN" : values.channel,
    mode: walkIn ? "IN_PERSON" : values.mode,
    videoLink: !walkIn && values.mode === "TELECONSULT" ? values.videoLink : null,
    notifyPatient: !walkIn && values.notifyPatient,
  };
}

export const cancelSchema = z.object({
  reason: z.string().trim().min(1, "Give the reason").max(300),
});

// "Running late" notice for the desk and the waiting room (decision 0025).
export const delaySchema = z.object({
  delayMinutes: z.coerce
    .number({ error: "Enter the minutes" })
    .int("Whole minutes only")
    .min(1, "Enter at least 1 minute")
    .max(600, "At most 600 minutes"),
  delayReason: z.string().trim().min(1, "Say why, in a few words").max(120),
});
