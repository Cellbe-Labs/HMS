import type { Metadata } from "next";
import { Suspense } from "react";
import { NewSupplierReturnPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Return stock to supplier" };

// ?purchaseId= makes it a return against that GRN; it is only known at request time.
async function NewReturn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { purchaseId } = await searchParams;
  return <NewSupplierReturnPage purchaseId={typeof purchaseId === "string" && purchaseId ? purchaseId : undefined} />;
}

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <RequirePermission permission="pharmacy.supplier_returns.manage">
      <Suspense fallback={<PageSkeleton />}>
        <NewReturn searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}
