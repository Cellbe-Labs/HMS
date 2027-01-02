"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { PageHeader } from "@/shared/components/page-header";
import { ApiError } from "@/shared/lib/api-client";
import { formatDay, formatPhone } from "@/shared/lib/format";
import { applyApiErrors } from "@/shared/lib/forms";
import { usePatientSearch, useRegisterPatient } from "../hooks/use-patients";
import { GENDER_LABELS } from "../labels";
import { emptyPatientDetails, formToPatientBody, patientDetailsSchema, type PatientDetailsForm, type PatientDetailsValues } from "../schemas/patient-schemas";
import type { DuplicateCandidate } from "../types";
import { PATIENT_FORM_SECTIONS, PatientDetailsFields } from "./patient-details-fields";

function prefilled({ name, phone }: { name: string; phone: string }): PatientDetailsForm {
  const parts = name.trim().split(/\s+/);
  const last = parts.length > 1 ? (parts.pop() ?? "") : "";
  return { ...emptyPatientDetails, firstName: parts.join(" "), lastName: last, phone };
}

// API field paths (nested) mapped to the flat form fields.
const API_FIELD_MAP: Record<string, keyof PatientDetailsForm> = {
  "idProof.number": "idProofNumber",
  "idProof.type": "idProofType",
  "emergencyContact.name": "emergencyName",
  "emergencyContact.phone": "emergencyPhone",
  "emergencyContact.relation": "emergencyRelation",
  "emergencyContact2.name": "emergency2Name",
  "emergencyContact2.phone": "emergency2Phone",
  "guardian.name": "guardianName",
  "guardian.phone": "guardianPhone",
};
// The rest of the API's fields have the same names as the form's.
const FORM_FIELDS = Object.keys(emptyPatientDetails);

// Warns as soon as a full 10-digit mobile number is typed and a patient already has it.
// Shows only their name and MRN, with a link to the record.
export function PhoneDuplicateNotice({ phone }: { phone: string }) {
  const digits = phone.replace(/\D/g, "").slice(-10);
  const valid = digits.length === 10;
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (!valid) return;
    const t = setTimeout(() => setTyped(digits), 400);
    return () => clearTimeout(t);
  }, [digits, valid]);
  const found = usePatientSearch({ page: 1, pageSize: 5, search: typed }, { enabled: valid && typed === digits });
  if (!valid || typed !== digits) return null;
  const match = found.data?.data.find((p) => p.phone.replace(/\D/g, "").slice(-10) === digits);
  if (!match) return null;
  return (
    <Alert tone="warning" title="A patient with this number already exists">
      <Link href={`/patients/${match.id}`} className="font-semibold underline">
        {match.fullName}
      </Link>{" "}
      <span className="font-mono">{match.mrn}</span>. Open the record instead of registering again.
    </Alert>
  );
}

// `prefill` fills the name and phone (a phone booking being registered). `afterRegister` runs once the
// patient is saved and returns where to go next (the caller decides what else happens).
export function RegisterPatientPage({
  prefill,
  afterRegister,
  banner,
}: {
  prefill?: { name: string; phone: string };
  afterRegister?: (patient: { id: string }) => Promise<string | void>;
  banner?: React.ReactNode;
} = {}) {
  const router = useRouter();
  const registerPatient = useRegisterPatient();
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<{ candidates: DuplicateCandidate[]; body: PatientDetailsValues } | null>(null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PatientDetailsForm>({ resolver: zodResolver(patientDetailsSchema), defaultValues: prefill ? prefilled(prefill) : emptyPatientDetails });

  const phone = useWatch({ control, name: "phone" }) ?? "";

  const send = (body: PatientDetailsValues, confirmNotDuplicate: boolean) => {
    setFormError(null);
    registerPatient.mutate(
      { ...body, confirmNotDuplicate },
      {
        onSuccess: async (patient) => {
          let next = `/patients/${patient.id}?registered=1`;
          if (afterRegister) {
            try {
              next = (await afterRegister(patient)) ?? next;
            } catch (e) {
              setFormError(`${patient.id ? "The patient is registered, but " : ""}${e instanceof Error ? e.message : "the next step failed"}. Open the appointment to finish.`);
              return;
            }
          }
          router.push(next);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === "POSSIBLE_DUPLICATES") {
            setDuplicates({ candidates: (error.details as { candidates: DuplicateCandidate[] }).candidates, body });
            return;
          }
          if (error instanceof ApiError) {
            for (const [path, message] of Object.entries(error.fieldErrors())) {
              const field = API_FIELD_MAP[path];
              if (field) setError(field, { message });
            }
          }
          setFormError(applyApiErrors(error, setError, FORM_FIELDS));
        },
      },
    );
  };

  const onSubmit = handleSubmit((values) => {
    if (values.idProofType && !values.idProofNumber) {
      setError("idProofNumber", { message: "Enter the ID number, or set the type to None" });
      return;
    }
    send(formToPatientBody(values), false);
  });

  return (
    <>
      <PageHeader title="Register patient" description="A new MRN is given when you save" />
      {banner}
      <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Sections of this form" className="sticky top-[76px] hidden flex-col gap-1 lg:flex">
          <p className="px-3 pb-1 text-caption text-ink-muted">Jump to</p>
          {PATIENT_FORM_SECTIONS.filter((s) => s.id !== "payment").map(({ id, title, icon: Icon }) => (
            <a key={id} href={`#pt-sec-${id}`} className="flex items-center gap-2 rounded-sm px-3 py-2 text-label text-ink-muted hover:bg-primary-soft hover:text-primary">
              <Icon size={16} aria-hidden /> {title}
            </a>
          ))}
        </nav>
        <form onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-5">
          {formError && <Alert tone="critical" title="Not registered">{formError}</Alert>}
          <PhoneDuplicateNotice phone={phone} />
          <PatientDetailsFields register={register} control={control} errors={errors} showPayment={false} />
          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-4 py-3">
            <Button type="submit" disabled={registerPatient.isPending}>
              {registerPatient.isPending ? "Registering…" : "Register patient"}
            </Button>
            <Link href="/patients" className={buttonClass("secondary")}>
              Cancel
            </Link>
            <span className="ml-auto hidden text-label text-ink-muted sm:inline">Fields marked * are required. The rest can be added later.</span>
          </div>
        </form>
      </div>

      <Dialog
        open={duplicates !== null}
        onClose={() => setDuplicates(null)}
        title="This patient may already be registered"
        description="Open the existing record if it is the same person. Register a new one only if you are sure it is someone else."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDuplicates(null)}>
              Go back and check
            </Button>
            <Button disabled={registerPatient.isPending} onClick={() => duplicates && send(duplicates.body, true)}>
              Register as a new patient
            </Button>
          </>
        }
      >
        <ul className="flex flex-col gap-2">
          {duplicates?.candidates.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border p-3">
              <div>
                <div className="font-semibold">{c.fullName}</div>
                <div className="text-label text-ink-muted">
                  <span className="font-mono text-ink">{c.mrn}</span> · {GENDER_LABELS[c.gender]} · born {formatDay(c.dateOfBirth)}
                  {c.dobIsEstimated && " (est.)"} · <span className="font-mono">{formatPhone(c.phone)}</span>
                  {c.city && ` · ${c.city}`}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.reasons.map((r) => (
                    <span key={r} className="rounded-sm bg-warning-soft px-2 py-0.5 text-caption font-medium text-warning">
                      {r}
                    </span>
                  ))}
                </div>
              </div>
              <Link href={`/patients/${c.id}`} className={buttonClass("secondary", "sm")}>
                Open this patient
              </Link>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}
