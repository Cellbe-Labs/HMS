"use client";

import { ChevronDown, CreditCard, IdCard, PhoneCall, Phone, ShieldCheck, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useWatch, type Control, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { Field, Input, Select } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { formatAge } from "@/shared/lib/format";
import { CATEGORY_LABELS, GENDER_LABELS, ID_PROOF_LABELS, MARITAL_LABELS } from "../labels";
import type { PatientDetailsForm } from "../schemas/patient-schemas";
import { GENDERS, ID_PROOF_TYPES, MARITAL_STATUSES, PATIENT_CATEGORIES, SCHEME_CATEGORIES } from "../types";

const CARD_LABEL: Partial<Record<string, string>> = {
  PMJAY: "PM-JAY beneficiary ID",
  CGHS: "CGHS card number",
  ECHS: "ECHS card number",
  OTHER_SCHEME: "Scheme card number",
  CORPORATE: "Employee ID (optional)",
  STAFF: "Staff ID (optional)",
};

// The sections, in order. The register page lists them in a side index that jumps to each one.
export const PATIENT_FORM_SECTIONS = [
  { id: "personal", title: "Personal", icon: UserRound },
  { id: "contact", title: "Contact and address", icon: Phone },
  { id: "payment", title: "Category and payment", icon: CreditCard },
  { id: "abha", title: "ABHA", icon: ShieldCheck },
  { id: "idproof", title: "ID proof", icon: IdCard },
  { id: "emergency", title: "Emergency contact", icon: PhoneCall },
  { id: "more", title: "More details", icon: UsersRound },
] as const satisfies readonly { id: string; title: string; icon: LucideIcon }[];

// Column spans inside a section. The form sits in a container that is either the wide page card or
// the narrow edit dialog, so widths follow the container, not the screen: one column when narrow,
// two when medium, six (so 2 + 2 + 2 or 3 + 3) when wide.
const SPAN = {
  third: "@3xl:col-span-2",
  half: "@3xl:col-span-3",
  twoThirds: "@3xl:col-span-4",
  full: "@md:col-span-2 @3xl:col-span-6",
} as const;

interface Props {
  register: UseFormRegister<PatientDetailsForm>;
  control: Control<PatientDetailsForm>;
  errors: FieldErrors<PatientDetailsForm>;
  // While editing, the stored ID number is not shown; leaving the field empty keeps it.
  existingIdProofLast4?: string | null;
  // "page": each section is a card (register screen). "dialog": plain sections with a divider.
  variant?: "page" | "dialog";
  // Category and insurance are left off registration for now (new patients are General); billing
  // and insurance will handle them. The edit dialog still shows them.
  showPayment?: boolean;
}

// An optional section is a disclosure: closed until the user opens it, but open at once when one
// of its fields has a value (editing) or an error. Its fields stay mounted while closed, so React
// Hook Form still registers and submits them.
function Section({
  id,
  variant,
  optional,
  description,
  fields,
  control,
  errors,
  children,
}: {
  id: (typeof PATIENT_FORM_SECTIONS)[number]["id"];
  variant: "page" | "dialog";
  optional?: boolean;
  description?: string;
  fields?: readonly (keyof PatientDetailsForm)[];
  control: Control<PatientDetailsForm>;
  errors?: FieldErrors<PatientDetailsForm>;
  children: ReactNode;
}) {
  const meta = PATIENT_FORM_SECTIONS.find((s) => s.id === id)!;
  const Icon = meta.icon;
  const headingId = `pt-section-${id}`;
  const bodyId = `pt-body-${id}`;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const values = useWatch({ control, name: (fields ?? []) as (keyof PatientDetailsForm)[] }) as unknown[];
  const filled = values.some((v) => v !== undefined && v !== null && v !== "");
  const failed = (fields ?? []).some((f) => !!errors?.[f]);
  const collapsible = !!optional && !!fields && !!control;
  const open = !collapsible || failed || (chosen ?? filled);
  return (
    <section
      id={`pt-sec-${id}`}
      aria-labelledby={headingId}
      className={
        variant === "page"
          ? "@container flex scroll-mt-20 flex-col gap-5 rounded-md border border-border bg-surface p-5 sm:p-6"
          : "@container flex flex-col gap-4 border-b border-border pb-6 last:border-b-0 last:pb-0"
      }
    >
      <header className="flex items-start gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md bg-primary-soft text-primary">
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="text-section-title">
            {collapsible ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setChosen(!open)}
                className="flex w-full cursor-pointer items-center gap-2 text-left outline-offset-4"
              >
                {meta.title}
                <span className="text-label font-normal text-ink-muted">Optional</span>
                <ChevronDown size={18} aria-hidden className={`ml-auto shrink-0 text-ink-muted transition-transform ${open ? "rotate-180" : ""}`} />
              </button>
            ) : (
              <>
                {meta.title}
                {optional && <span className="ml-2 text-label font-normal text-ink-muted">Optional</span>}
              </>
            )}
          </h2>
          {description && <p className="text-label text-ink-muted">{description}</p>}
        </div>
      </header>
      <div id={bodyId} hidden={!open} className={open ? "grid gap-x-4 gap-y-4 @md:grid-cols-2 @3xl:grid-cols-6" : "hidden"}>
        {children}
      </div>
    </section>
  );
}

// Small selectable chips for a short fixed choice. A real radio group underneath, so it works
// with the keyboard and screen readers; the chip only changes how the radio looks.
function Chips<T extends string>({
  name,
  label,
  required,
  options,
  register,
  error,
  className = "",
}: {
  name: "gender" | "birthMode";
  label: string;
  required?: boolean;
  options: readonly { value: T; label: string }[];
  register: UseFormRegister<PatientDetailsForm>;
  error?: string;
  className?: string;
}) {
  const labelId = `pt-${name}-label`;
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <span id={labelId} className="text-label font-medium text-ink">
        {label}
        {required && <span className="text-critical"> *</span>}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-10 cursor-pointer items-center rounded-sm border border-border-strong bg-surface px-3 text-body text-ink hover:bg-primary-soft has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:font-semibold has-[:checked]:text-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus"
          >
            <input type="radio" value={o.value} className="sr-only" {...register(name)} />
            {o.label}
          </label>
        ))}
      </div>
      {error && <p className="text-label font-medium text-critical">{error}</p>}
    </div>
  );
}

const MORE_FIELDS = [
  "maritalStatus", "occupation", "nationality", "preferredLanguage", "referredBy", "guardianName", "guardianRelation", "guardianPhone",
  "emergency2Name", "emergency2Relation", "emergency2Phone", "staffNote",
] as const;

const BIRTH_OPTIONS = [
  { value: "dob", label: "Date of birth" },
  { value: "age", label: "Age only" },
] as const;

// The patient's details, used both when registering and when editing.
export function PatientDetailsFields({ register, control, errors, existingIdProofLast4, variant = "page", showPayment = true }: Props) {
  const birthMode = useWatch({ control, name: "birthMode" });
  const dateOfBirth = useWatch({ control, name: "dateOfBirth" });
  const idProofType = useWatch({ control, name: "idProofType" });
  const category = useWatch({ control, name: "category" });
  const cardLabel = CARD_LABEL[category];
  const field = (name: keyof PatientDetailsForm) => ({ id: `pt-${name}`, invalid: !!errors[name], ...register(name) });
  const age = birthMode === "dob" && /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth ?? "") ? formatAge(dateOfBirth) : null;

  return (
    <div className="flex flex-col gap-5">
      <Section id="personal" variant={variant} control={control}>
        <Field label="First name" htmlFor="pt-firstName" required error={errors.firstName?.message} className={SPAN.third}>
          <Input autoComplete="off" autoFocus {...field("firstName")} />
        </Field>
        <Field label="Middle name" htmlFor="pt-middleName" error={errors.middleName?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("middleName")} />
        </Field>
        <Field label="Last name" htmlFor="pt-lastName" error={errors.lastName?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("lastName")} />
        </Field>
        <Chips
          name="gender"
          label="Gender"
          required
          register={register}
          options={GENDERS.map((g) => ({ value: g, label: GENDER_LABELS[g] }))}
          error={errors.gender?.message}
          className={SPAN.half}
        />
        <div className={`flex flex-col gap-3 ${SPAN.half}`}>
          <Chips name="birthMode" label="Birth details" register={register} options={BIRTH_OPTIONS} />
          {birthMode === "dob" ? (
            <Field label="Date of birth" htmlFor="pt-dateOfBirth" required hint={age ? `Age ${age}` : undefined} error={errors.dateOfBirth?.message}>
              <DatePicker className="max-w-48" {...field("dateOfBirth")} />
            </Field>
          ) : (
            <Field label="Age in years" htmlFor="pt-ageYears" required hint="The date of birth is estimated from the age." error={errors.ageYears?.message}>
              <Input inputMode="numeric" className="max-w-28 font-mono" {...field("ageYears")} />
            </Field>
          )}
        </div>
      </Section>

      <Section id="contact" variant={variant} control={control} description="The mobile number finds the patient later and receives reminders.">
        <Field label="Mobile number" htmlFor="pt-phone" required error={errors.phone?.message} className={SPAN.third}>
          <Input type="tel" autoComplete="off" className="font-mono" {...field("phone")} />
        </Field>
        <Field label="Other phone" htmlFor="pt-alternatePhone" error={errors.alternatePhone?.message} className={SPAN.third}>
          <Input type="tel" autoComplete="off" className="font-mono" {...field("alternatePhone")} />
        </Field>
        <Field label="Email" htmlFor="pt-email" error={errors.email?.message} className={SPAN.third}>
          <Input type="email" autoComplete="off" {...field("email")} />
        </Field>
        <Field label="Address" htmlFor="pt-addressLine1" error={errors.addressLine1?.message} className={SPAN.half}>
          <Input autoComplete="off" {...field("addressLine1")} />
        </Field>
        <Field label="Address line 2" htmlFor="pt-addressLine2" error={errors.addressLine2?.message} className={SPAN.half}>
          <Input autoComplete="off" {...field("addressLine2")} />
        </Field>
        <Field label="City / town" htmlFor="pt-city" error={errors.city?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("city")} />
        </Field>
        <Field label="State" htmlFor="pt-state" error={errors.state?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("state")} />
        </Field>
        <Field label="PIN code" htmlFor="pt-postalCode" error={errors.postalCode?.message} className={SPAN.third}>
          <Input inputMode="numeric" maxLength={6} className="font-mono" {...field("postalCode")} />
        </Field>
      </Section>

      {showPayment && (
        <Section id="payment" variant={variant} control={control} description="The category decides the price list used on bills.">
          <Field label="Patient category" htmlFor="pt-category" error={errors.category?.message} className={SPAN.third}>
            <Select {...field("category")}>
              {PATIENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          {category === "CORPORATE" && (
            <Field label="Company" htmlFor="pt-corporateName" required error={errors.corporateName?.message} className={SPAN.third}>
              <Input autoComplete="off" {...field("corporateName")} />
            </Field>
          )}
          {cardLabel && (
            <Field
              label={cardLabel}
              htmlFor="pt-categoryCardNumber"
              required={SCHEME_CATEGORIES.includes(category)}
              error={errors.categoryCardNumber?.message}
              className={SPAN.third}
            >
              <Input autoComplete="off" className="font-mono uppercase" {...field("categoryCardNumber")} />
            </Field>
          )}
          <Field label="Insurance company" htmlFor="pt-insurerName" error={errors.insurerName?.message} className={SPAN.third}>
            <Input autoComplete="off" {...field("insurerName")} />
          </Field>
          <Field label="Policy number" htmlFor="pt-insurancePolicyNumber" error={errors.insurancePolicyNumber?.message} className={SPAN.third}>
            <Input autoComplete="off" className="font-mono" {...field("insurancePolicyNumber")} />
          </Field>
          <Field label="Policy valid until" htmlFor="pt-insuranceValidUntil" error={errors.insuranceValidUntil?.message} className={SPAN.third}>
            <DatePicker {...field("insuranceValidUntil")} />
          </Field>
        </Section>
      )}

      <Section
        id="abha"
        variant={variant}
        optional
        fields={["abhaNumber", "abhaAddress"]}
        control={control}
        errors={errors}
        description="Ayushman Bharat Health Account. Type it from the patient's card or app. Creating one and Aadhaar checks start once the hospital connects to ABDM."
      >
        <Field label="ABHA number" htmlFor="pt-abhaNumber" hint="14 digits, like 12-3456-7890-1234" error={errors.abhaNumber?.message} className={SPAN.half}>
          <Input inputMode="numeric" autoComplete="off" className="font-mono" {...field("abhaNumber")} />
        </Field>
        <Field label="ABHA address" htmlFor="pt-abhaAddress" hint="Like name@abdm" error={errors.abhaAddress?.message} className={SPAN.half}>
          <Input autoComplete="off" className="font-mono lowercase" {...field("abhaAddress")} />
        </Field>
      </Section>

      <Section id="idproof" variant={variant} optional fields={["idProofType", "idProofNumber"]} control={control} errors={errors} description="Stored encrypted. Only the last 4 characters are shown afterwards.">
        <Field label="Type of ID" htmlFor="pt-idProofType" error={errors.idProofType?.message} className={SPAN.third}>
          <Select {...field("idProofType")}>
            <option value="">None</option>
            {ID_PROOF_TYPES.map((t) => (
              <option key={t} value={t}>
                {ID_PROOF_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        {idProofType && (
          <Field
            label="ID number"
            htmlFor="pt-idProofNumber"
            hint={
              existingIdProofLast4
                ? `Stored number ends ${existingIdProofLast4}. Leave empty to keep it.`
                : idProofType === "AADHAAR"
                  ? "Checked, then only the last 4 digits are kept. Aadhaar is optional."
                  : undefined
            }
            error={errors.idProofNumber?.message}
            className={SPAN.third}
          >
            <Input autoComplete="off" className="font-mono uppercase" {...field("idProofNumber")} />
          </Field>
        )}
      </Section>

      <Section id="emergency" variant={variant} optional fields={["emergencyName", "emergencyRelation", "emergencyPhone"]} control={control} errors={errors} description="Someone to call if the patient cannot be reached.">
        <Field label="Name" htmlFor="pt-emergencyName" error={errors.emergencyName?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("emergencyName")} />
        </Field>
        <Field
          label="Relation"
          htmlFor="pt-emergencyRelation"
          hint="For example Husband, Mother"
          error={errors.emergencyRelation?.message}
          className={SPAN.third}
        >
          <Input autoComplete="off" {...field("emergencyRelation")} />
        </Field>
        <Field label="Phone" htmlFor="pt-emergencyPhone" error={errors.emergencyPhone?.message} className={SPAN.third}>
          <Input type="tel" autoComplete="off" className="font-mono" {...field("emergencyPhone")} />
        </Field>
      </Section>

      <Section id="more" variant={variant} optional fields={MORE_FIELDS} control={control} errors={errors} description="Helps the desk and the care team. None of this is needed to register.">
        <Field label="Marital status" htmlFor="pt-maritalStatus" error={errors.maritalStatus?.message} className={SPAN.third}>
          <Select {...field("maritalStatus")}>
            <option value="">Not recorded</option>
            {MARITAL_STATUSES.map((m) => (
              <option key={m} value={m}>
                {MARITAL_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Occupation" htmlFor="pt-occupation" error={errors.occupation?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("occupation")} />
        </Field>
        <Field label="Nationality" htmlFor="pt-nationality" error={errors.nationality?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("nationality")} />
        </Field>
        <Field
          label="Preferred language"
          htmlFor="pt-preferredLanguage"
          hint="For explaining consent and instructions"
          error={errors.preferredLanguage?.message}
          className={SPAN.third}
        >
          <Input autoComplete="off" {...field("preferredLanguage")} />
        </Field>
        <Field
          label="Referred by"
          htmlFor="pt-referredBy"
          hint="A doctor, hospital, camp, or self"
          error={errors.referredBy?.message}
          className={SPAN.twoThirds}
        >
          <Input autoComplete="off" {...field("referredBy")} />
        </Field>
        <Field
          label="Guardian name"
          htmlFor="pt-guardianName"
          hint="Father, spouse or legal guardian"
          error={errors.guardianName?.message}
          className={SPAN.third}
        >
          <Input autoComplete="off" {...field("guardianName")} />
        </Field>
        <Field label="Guardian relation" htmlFor="pt-guardianRelation" error={errors.guardianRelation?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("guardianRelation")} />
        </Field>
        <Field label="Guardian phone" htmlFor="pt-guardianPhone" error={errors.guardianPhone?.message} className={SPAN.third}>
          <Input type="tel" autoComplete="off" className="font-mono" {...field("guardianPhone")} />
        </Field>
        <Field label="Second contact name" htmlFor="pt-emergency2Name" error={errors.emergency2Name?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("emergency2Name")} />
        </Field>
        <Field label="Second contact relation" htmlFor="pt-emergency2Relation" error={errors.emergency2Relation?.message} className={SPAN.third}>
          <Input autoComplete="off" {...field("emergency2Relation")} />
        </Field>
        <Field label="Second contact phone" htmlFor="pt-emergency2Phone" error={errors.emergency2Phone?.message} className={SPAN.third}>
          <Input type="tel" autoComplete="off" className="font-mono" {...field("emergency2Phone")} />
        </Field>
        <Field
          label="Note for staff"
          htmlFor="pt-staffNote"
          hint="Shown on the patient banner, for example needs a wheelchair. Not for clinical notes."
          error={errors.staffNote?.message}
          className={SPAN.full}
        >
          <Input autoComplete="off" maxLength={200} {...field("staffNote")} />
        </Field>
      </Section>
    </div>
  );
}
