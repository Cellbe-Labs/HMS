import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Pharmacy report" };

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

// The filters (?from=&to=&by=...) are only known at request time, so they are read inside Suspense.
async function Report({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ report }, q] = await Promise.all([params, searchParams]);
  const initial = { from: one(q.from), to: one(q.to), search: one(q.search), by: one(q.by), mode: one(q.mode), days: one(q.days), patientId: one(q.patientId), schedule: one(q.schedule) };
  return <ReportPage reportKey={report} initial={initial} />;
}

export default function Page(props: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <RequirePermission permission="pharmacy.reports.read">
      <Suspense fallback={<PageSkeleton />}>
        <Report {...props} />
      </Suspense>
    </RequirePermission>
  );
}
