import type { Metadata } from "next";
import { Suspense } from "react";
import { PurchaseDetailPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Goods received note" };

// The id is only known at request time, so it is read inside Suspense.
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchaseDetailPage purchaseId={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <RequirePermission permission="pharmacy.read">
      <Suspense fallback={<PageSkeleton />}>
        <Loaded params={params} />
      </Suspense>
    </RequirePermission>
  );
}
