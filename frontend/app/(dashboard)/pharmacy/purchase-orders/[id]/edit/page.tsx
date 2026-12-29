import type { Metadata } from "next";
import { Suspense } from "react";
import { PurchaseOrderEditPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Change purchase order" };

// The id is only known at request time, so it is read inside Suspense.
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PurchaseOrderEditPage orderId={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <RequirePermission permission="pharmacy.purchase_orders.manage">
      <Suspense fallback={<PageSkeleton />}>
        <Loaded params={params} />
      </Suspense>
    </RequirePermission>
  );
}
