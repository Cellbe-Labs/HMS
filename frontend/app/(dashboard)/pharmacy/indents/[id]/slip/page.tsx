import type { Metadata } from "next";
import { Suspense } from "react";
import { IndentSlipPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Indent slip" };

// The id and the kind (?kind=issue or ?kind=return) are known only at request time.
async function Slip({ params, searchParams }: { params: PageProps<"/pharmacy/indents/[id]/slip">["params"]; searchParams: PageProps<"/pharmacy/indents/[id]/slip">["searchParams"] }) {
  const { id } = await params;
  const { kind } = await searchParams;
  return <IndentSlipPage indentId={id} kind={kind === "return" ? "return" : "issue"} />;
}

export default function Page({ params, searchParams }: PageProps<"/pharmacy/indents/[id]/slip">) {
  return (
    <RequirePermission permission="pharmacy.indents.read">
      <Suspense fallback={<PageSkeleton />}>
        <Slip params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}
