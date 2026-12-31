import type { Metadata } from "next";
import { Suspense } from "react";
import { ReturnNotePage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Credit note" };

// The id is only known at request time, so it is read inside Suspense.
async function Note({ params }: { params: PageProps<"/pharmacy/returns/[id]">["params"] }) {
  const { id } = await params;
  return <ReturnNotePage returnId={id} />;
}

export default function Page({ params }: PageProps<"/pharmacy/returns/[id]">) {
  return (
    <RequirePermission permission="pharmacy.read">
      <Suspense fallback={<PageSkeleton />}>
        <Note params={params} />
      </Suspense>
    </RequirePermission>
  );
}
