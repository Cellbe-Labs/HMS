import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportPrintPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Pharmacy report" };

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

async function Print({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ report }, q] = await Promise.all([params, searchParams]);
  const filter = { from: one(q.from), to: one(q.to), search: one(q.search), by: one(q.by), mode: one(q.mode), days: one(q.days), patientId: one(q.patientId), schedule: one(q.schedule) };
  return <ReportPrintPage reportKey={report} filter={filter} />;
}

export default function Page(props: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <RequirePermission permission="pharmacy.reports.read">
      <Suspense fallback={<PageSkeleton />}>
        <Print {...props} />
      </Suspense>
    </RequirePermission>
  );
}
