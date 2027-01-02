"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { BED_TYPE_LABELS, BED_TYPES } from "@/features/beds";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { ContentSkeleton, PageSkeleton } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDay, formatMoney } from "@/shared/lib/format";
import { useAdmissionEstimate, useEstimatePackages } from "../hooks/use-ipd";
import { estimateFormSchema, type EstimateFormInput, type EstimateFormValues } from "../schemas/ipd-schemas";
import type { AdmissionEstimateQuery, IpdAdmissionEstimate } from "../types";

function EstimateTable({ estimate }: { estimate: IpdAdmissionEstimate }) {
  const rows: { label: string; detail?: string; minor: number }[] = [
    {
      label: `Room: ${BED_TYPE_LABELS[estimate.bedType]}`,
      detail: `${formatMoney(estimate.dailyRateMinor)} a day x ${estimate.days} ${estimate.days === 1 ? "day" : "days"}`,
      minor: estimate.roomMinor,
    },
  ];
  if (estimate.roomTaxMinor > 0) rows.push({ label: `Tax on room (${estimate.taxPercent}%)`, minor: estimate.roomTaxMinor });
  if (estimate.package) {
    rows.push({ label: `Package: ${estimate.package.name}`, detail: estimate.package.code, minor: estimate.package.priceMinor });
    if (estimate.package.taxMinor > 0) rows.push({ label: "Tax on package", minor: estimate.package.taxMinor });
  }

  return (
    <div className="flex flex-col gap-3">
      <table className="w-full border-collapse text-[10pt]">
        <caption className="sr-only">Estimated charges</caption>
        <thead>
          <tr className="border-b border-ink text-left">
            <th scope="col" className="py-1.5">Item</th>
            <th scope="col" className="py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-border">
              <td className="py-1.5">
                {r.label}
                {r.detail && <span className="block text-[8.5pt] text-ink-muted">{r.detail}</span>}
              </td>
              <td className="py-1.5 text-right font-mono">{formatMoney(r.minor)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <th scope="row" className="py-2 text-left">Estimated total</th>
            <td className="py-2 text-right font-mono">{formatMoney(estimate.totalMinor)}</td>
          </tr>
          <tr>
            <th scope="row" className="py-1 text-left font-normal">Suggested advance deposit</th>
            <td className="py-1 text-right font-mono">{formatMoney(estimate.depositSuggestedMinor)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="text-[8.5pt] text-ink-muted">
        An estimate, not a bill. Room tariff in force from {formatDay(estimate.tariffEffectiveFrom)}. Medicines, tests, procedures and
        doctor visits outside the package are charged as used. The final bill is made from the actual stay.
      </p>
    </div>
  );
}

// A printable estimate for a planned admission: bed type x expected days at today's tariff, an
// optional package, and a suggested deposit. Nothing is saved.
export function AdmissionEstimatePage() {
  const hospital = useHospital();
  const canSeePackages = usePermission("billing.read");
  const packages = useEstimatePackages(canSeePackages);
  const [query, setQuery] = useState<AdmissionEstimateQuery | null>(null);
  const estimate = useAdmissionEstimate(query);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EstimateFormInput, unknown, EstimateFormValues>({
    resolver: zodResolver(estimateFormSchema),
    defaultValues: { bedType: "GENERAL", days: "3", packageId: "" },
  });

  if (hospital.isPending) return <PageSkeleton />;
  if (hospital.isError) {
    return (
      <Alert tone="critical" title="Hospital details could not load">
        {hospital.error.message}
      </Alert>
    );
  }

  const submit = handleSubmit((values) => setQuery(values));

  return (
    <div className="flex flex-col gap-4">
      <div className="print:hidden">
        <PageHeader title="Cost estimate" description="Room and package only. Tests, doctor visits and medicines are not included and are billed as used." />
      </div>
      <form onSubmit={submit} noValidate className="grid gap-4 rounded-md border border-border bg-surface p-4 sm:grid-cols-[1fr_8rem_1fr_auto] sm:items-end print:hidden">
        <Field label="Bed type" htmlFor="est-type" required error={errors.bedType?.message}>
          <Select id="est-type" {...register("bedType")}>
            {BED_TYPES.map((t) => (
              <option key={t} value={t}>
                {BED_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Expected days" htmlFor="est-days" required error={errors.days?.message}>
          <Input id="est-days" inputMode="numeric" className="font-mono" invalid={!!errors.days} {...register("days")} />
        </Field>
        {canSeePackages ? (
          <Field label="Package (optional)" htmlFor="est-package" hint={packages.error ? "The packages could not load." : undefined}>
            <Select id="est-package" {...register("packageId")}>
              <option value="">No package</option>
              {(packages.data?.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatMoney(p.priceMinor)})
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <div />
        )}
        <Button type="submit">Make estimate</Button>
      </form>

      {query === null ? (
        <Alert tone="info" title="Choose the bed type and days">
          The estimate uses today&apos;s room tariff. Make it, then print it for the patient.
        </Alert>
      ) : estimate.isPending ? (
        <ContentSkeleton />
      ) : estimate.isError ? (
        <Alert tone="critical" title="No estimate">
          {estimate.error.message}
        </Alert>
      ) : (
        <PrintLayout hospital={hospital.data} title="Admission estimate" subtitle="Estimate only, not a bill" backHref="/ipd" backLabel="Back to inpatients">
          <EstimateTable estimate={estimate.data.data} />
        </PrintLayout>
      )}
    </div>
  );
}
