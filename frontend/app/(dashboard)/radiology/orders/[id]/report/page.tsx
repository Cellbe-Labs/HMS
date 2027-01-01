import type { Metadata } from "next";
import { Suspense } from "react";
import { RadiologyReportPrintPage } from "@/features/radiology";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Imaging report" };

async function PrintDetail({ params }: { params: PageProps<"/radiology/orders/[id]/report">["params"] }) {
  const { id } = await params;
  return <RadiologyReportPrintPage orderId={id} />;
}

export default function Page({ params }: PageProps<"/radiology/orders/[id]/report">) {
  return (
    <RequirePermission permission="radiology.read">
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <PrintDetail params={params} />
      </Suspense>
    </RequirePermission>
  );
}
