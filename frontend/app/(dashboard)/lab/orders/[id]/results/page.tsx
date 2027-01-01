import type { Metadata } from "next";
import { Suspense } from "react";
import { ResultsEntryPage } from "@/features/lab";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Enter Lab Results" };

async function Detail({ params }: { params: PageProps<"/lab/orders/[id]/results">["params"] }) {
  const { id } = await params;
  return <ResultsEntryPage orderId={id} />;
}

export default function Page({ params }: PageProps<"/lab/orders/[id]/results">) {
  return (
    <RequirePermission permission="lab.results.enter">
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <Detail params={params} />
      </Suspense>
    </RequirePermission>
  );
}
