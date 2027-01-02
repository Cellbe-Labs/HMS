"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { LocateFixed } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { applyApiErrors } from "@/shared/lib/forms";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { useMinimumLoading } from "@/shared/hooks/use-minimum-loading";
import { formatDateTime } from "@/shared/lib/format";
import { GeolocationError, getCurrentPosition, type Position } from "@/shared/lib/geolocation";
import { useHospital, useUpdateHospital } from "../hooks/use-settings";
import { hospitalSchema, type HospitalFormInput, type HospitalValues } from "../schemas/settings-schemas";
import type { Hospital } from "../types";
import { LogoUpload } from "./logo-upload";

const TIME_ZONES = Intl.supportedValuesOf("timeZone");
const FIELDS = Object.keys(hospitalSchema.shape);

function toFormValues(h: Hospital): HospitalFormInput {
  return {
    name: h.name,
    legalName: h.legalName ?? "",
    addressLine1: h.addressLine1,
    addressLine2: h.addressLine2 ?? "",
    city: h.city,
    state: h.state,
    postalCode: h.postalCode,
    country: h.country,
    phone: h.phone,
    email: h.email ?? "",
    website: h.website ?? "",
    taxNumber: h.taxNumber ?? "",
    registrationNumber: h.registrationNumber ?? "",
    drugLicenceNumber: h.drugLicenceNumber ?? "",
    hfrId: h.hfrId ?? "",
    timezone: h.timezone,
    currency: h.currency,
    sessionIdleMinutes: String(h.sessionIdleMinutes),
    latitude: h.latitude === null ? "" : String(h.latitude),
    longitude: h.longitude === null ? "" : String(h.longitude),
    geofenceRadiusMeters: String(h.geofenceRadiusMeters),
  };
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 border-b border-border pb-6 last:border-b-0 lg:grid-cols-[240px_1fr]">
      <div>
        <h2 className="text-section-title">{title}</h2>
        {description && <p className="text-label text-ink-muted">{description}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function HospitalForm({ hospital, canEdit }: { hospital: Hospital; canEdit: boolean }) {
  // The browser lists canonical names only (Asia/Calcutta, not Asia/Kolkata). Keep the saved zone
  // in the list, or the select would silently show, and save, the first zone instead.
  const timeZones = TIME_ZONES.includes(hospital.timezone) ? TIME_ZONES : [hospital.timezone, ...TIME_ZONES];
  const update = useUpdateHospital();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<HospitalFormInput, unknown, HospitalValues>({
    resolver: zodResolver(hospitalSchema),
    defaultValues: toFormValues(hospital),
    disabled: !canEdit,
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    update.mutate({ ...values, version: hospital.version }, {
      onSuccess: (saved) => reset(toFormValues(saved)),
      onError: (error) => setFormError(applyApiErrors(error, setError, FIELDS)),
    });
  });

  const field = (name: keyof HospitalFormInput) => ({ id: name, invalid: !!errors[name], ...register(name) });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6 rounded-md border border-border bg-surface p-4 sm:p-6">
      {formError && <Alert tone="critical" title="Not saved">{formError}</Alert>}
      {update.isSuccess && !isDirty && <Alert tone="success" title="Hospital profile saved">New prints use these details straight away.</Alert>}

      <Section title="Identity" description="Shown at the top of bills, prescriptions, reports and the discharge summary.">
        <Field label="Hospital name" htmlFor="name" required error={errors.name?.message} className="sm:col-span-2">
          <Input {...field("name")} />
        </Field>
        <Field label="Legal name (optional)" htmlFor="legalName" hint="If different from the name above." error={errors.legalName?.message}>
          <Input {...field("legalName")} />
        </Field>
        <Field label="Tax number (optional)" htmlFor="taxNumber" hint="For example a GSTIN." error={errors.taxNumber?.message}>
          <Input className="font-mono" {...field("taxNumber")} />
        </Field>
        <Field label="Registration number (optional)" htmlFor="registrationNumber" error={errors.registrationNumber?.message}>
          <Input className="font-mono" {...field("registrationNumber")} />
        </Field>
        <Field label="Drug licence number (optional)" htmlFor="drugLicenceNumber" hint="Retail licence, for example Form 20 and 21 numbers. Printed on pharmacy invoices." error={errors.drugLicenceNumber?.message} className="sm:col-span-2">
          <Input className="font-mono" {...field("drugLicenceNumber")} />
        </Field>
        <Field label="ABDM facility ID, HFR (optional)" htmlFor="hfrId" hint="From the Health Facility Registry, for linking records with ABHA later." error={errors.hfrId?.message}>
          <Input className="max-w-56 font-mono uppercase" placeholder="IN2910000123" {...field("hfrId")} />
        </Field>
      </Section>

      <Section title="Address and contact">
        <Field label="Address line 1" htmlFor="addressLine1" required error={errors.addressLine1?.message} className="sm:col-span-2">
          <Input autoComplete="address-line1" {...field("addressLine1")} />
        </Field>
        <Field label="Address line 2 (optional)" htmlFor="addressLine2" error={errors.addressLine2?.message} className="sm:col-span-2">
          <Input autoComplete="address-line2" {...field("addressLine2")} />
        </Field>
        <Field label="City" htmlFor="city" required error={errors.city?.message}>
          <Input {...field("city")} />
        </Field>
        <Field label="State" htmlFor="state" required error={errors.state?.message}>
          <Input {...field("state")} />
        </Field>
        <Field label="Postal code" htmlFor="postalCode" required error={errors.postalCode?.message}>
          <Input className="max-w-40 font-mono" {...field("postalCode")} />
        </Field>
        <Field label="Country code" htmlFor="country" required hint="2 letters, for example IN." error={errors.country?.message}>
          <Input className="max-w-24 font-mono uppercase" maxLength={2} {...field("country")} />
        </Field>
        <Field label="Phone" htmlFor="phone" required error={errors.phone?.message}>
          <Input type="tel" className="max-w-56 font-mono" {...field("phone")} />
        </Field>
        <Field label="Email (optional)" htmlFor="email" error={errors.email?.message}>
          <Input type="email" {...field("email")} />
        </Field>
        <Field label="Website (optional)" htmlFor="website" error={errors.website?.message} className="sm:col-span-2">
          <Input type="url" {...field("website")} />
        </Field>
      </Section>

      <Section title="Regional and security">
        <Field label="Time zone" htmlFor="timezone" required hint="Times are stored in UTC and shown in this zone." error={errors.timezone?.message}>
          <Select {...field("timezone")}>
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Currency code" htmlFor="currency" required hint="3 letters, for example INR." error={errors.currency?.message}>
          <Input className="max-w-24 font-mono uppercase" maxLength={3} {...field("currency")} />
        </Field>
        <Field
          label="Log out after inactivity (minutes)"
          htmlFor="sessionIdleMinutes"
          required
          hint="Staff see a warning one minute before. Between 5 and 120."
          error={errors.sessionIdleMinutes?.message}
        >
          <Input type="number" inputMode="numeric" min={5} max={120} className="max-w-24 font-mono" {...field("sessionIdleMinutes")} />
        </Field>
      </Section>

      <Section title="Location for staff check-in" description="Staff check in and out from their phone with GPS, and only within this distance of the hospital.">
        <Field label="Latitude" htmlFor="latitude" hint="Decimal degrees, for example 18.5204." error={errors.latitude?.message}>
          <Input inputMode="decimal" className="max-w-40 font-mono" {...field("latitude")} />
        </Field>
        <Field label="Longitude" htmlFor="longitude" hint="Decimal degrees, for example 73.8567." error={errors.longitude?.message}>
          <Input inputMode="decimal" className="max-w-40 font-mono" {...field("longitude")} />
        </Field>
        <Field label="Check-in radius (metres)" htmlFor="geofenceRadiusMeters" required hint="Between 50 and 5000. 300 suits most campuses." error={errors.geofenceRadiusMeters?.message}>
          <Input type="number" inputMode="numeric" min={50} max={5000} className="max-w-24 font-mono" {...field("geofenceRadiusMeters")} />
        </Field>
        {canEdit && (
          <UseMyLocation
            onFound={(p) => {
              setValue("latitude", p.latitude.toFixed(6), { shouldDirty: true, shouldValidate: true });
              setValue("longitude", p.longitude.toFixed(6), { shouldDirty: true, shouldValidate: true });
            }}
          />
        )}
      </Section>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!isDirty || update.isPending}>
            {update.isPending ? "Saving…" : "Save hospital profile"}
          </Button>
          <Button variant="secondary" disabled={!isDirty} onClick={() => reset()}>
            Undo changes
          </Button>
        </div>
      )}
    </form>
  );
}

// Fills latitude and longitude from this device's GPS: stand inside the hospital and press it.
function UseMyLocation({ onFound }: { onFound: (p: Position) => void }) {
  const [state, setState] = useState<{ busy: boolean; message: string | null; accuracy: number | null }>({ busy: false, message: null, accuracy: null });
  const locate = () => {
    setState({ busy: true, message: null, accuracy: null });
    getCurrentPosition().then(
      (p) => {
        onFound(p);
        setState({ busy: false, message: null, accuracy: Math.round(p.accuracyMeters) });
      },
      (e: unknown) => setState({ busy: false, message: e instanceof GeolocationError ? e.message : "Your location could not be found.", accuracy: null }),
    );
  };
  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={locate} disabled={state.busy}>
          <LocateFixed size={18} aria-hidden /> {state.busy ? "Finding location…" : "Use my current location"}
        </Button>
        {state.accuracy !== null && (
          <span className="text-label text-ink-muted" role="status">
            Filled in, accurate to <span className="font-mono">{state.accuracy} m</span>. Save to keep it.
          </span>
        )}
      </div>
      {state.message && (
        <Alert tone="warning" title="Location not found">
          {state.message.replace("to check in", "to fill in the hospital location")}
        </Alert>
      )}
    </div>
  );
}

// What any staff member may see: the facts printed on bills and the public website.
function HospitalDetails({ hospital: h }: { hospital: Hospital }) {
  const address = [h.addressLine1, h.addressLine2, `${h.city}, ${h.state} ${h.postalCode}`].filter(Boolean).join(", ");
  const rows: [string, ReactNode][] = [
    ["Name", h.name],
    ["Legal name", h.legalName],
    ["Address", address],
    ["Phone", <a key="p" className="font-mono text-primary underline-offset-2 hover:underline" href={`tel:${h.phone}`}>{h.phone}</a>],
    ["Email", h.email && <a key="e" className="text-primary underline-offset-2 hover:underline" href={`mailto:${h.email}`}>{h.email}</a>],
    ["Website", h.website && <a key="w" className="text-primary underline-offset-2 hover:underline" href={h.website} target="_blank" rel="noreferrer">{h.website}</a>],
    ["GSTIN", h.taxNumber && <span key="g" className="font-mono">{h.taxNumber}</span>],
    ["Registration no.", h.registrationNumber && <span key="r" className="font-mono">{h.registrationNumber}</span>],
    ["Drug licence no.", h.drugLicenceNumber && <span key="d" className="font-mono">{h.drugLicenceNumber}</span>],
    ["ABDM facility ID (HFR)", h.hfrId && <span key="h" className="font-mono">{h.hfrId}</span>],
  ];
  return (
    <section aria-label="Hospital details" className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {h.logoUrl && <img src={h.logoUrl} alt="" className="size-16 rounded-sm border border-border object-contain" />}
        <div>
          <h2 className="text-section-title">{h.name}</h2>
          {h.branch && <p className="text-label text-ink-muted">{h.branch.name}</p>}
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[12rem_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-label text-ink-muted">{label}</dt>
            <dd>{value || <span className="text-ink-muted" aria-label="Not set">—</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function HospitalProfilePage() {
  const hospital = useHospital();
  const showLoading = useMinimumLoading(hospital.isPending);
  const canEdit = usePermission("settings.hospital.update");
  return (
    <>
      <PageHeader
        title={canEdit ? "Hospital profile" : "Hospital details"}
        description={hospital.data ? `Last updated ${formatDateTime(hospital.data.updatedAt, hospital.data.timezone)}` : undefined}
      />
      {hospital.isError && (hospital.error instanceof ApiError && hospital.error.status === 403 ? (
        <Alert tone="info" title="Only an admin can open this page">If you need it, ask an admin.</Alert>
      ) : (
        <Alert tone="critical" title="Hospital profile could not load">{hospital.error.message}</Alert>
      ))}
      {showLoading && <ContentSkeleton />}
      {hospital.data && !showLoading && (
        <>
          {canEdit ? (
            <>
              <LogoUpload hospital={hospital.data} canEdit />
              <HospitalForm hospital={hospital.data} canEdit />
            </>
          ) : (
            <HospitalDetails hospital={hospital.data} />
          )}
        </>
      )}
    </>
  );
}
