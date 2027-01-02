import type { Metadata } from "next";
import { Suspense } from "react";
import { LeadsPage } from "@/features/crm";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Enquiries" };

async function Enquiries({ searchParams }: { searchParams: PageProps<"/crm">["searchParams"] }) {
  const { tab } = await searchParams;
  return <LeadsPage initialTab={tab === "due" ? "due" : "all"} />;
}

// ?tab=due opens the call-backs due today (the old /crm/tasks address redirects here).
export default function Page(props: PageProps<"/crm">) {
  return (
    <RequirePermission anyOf={["crm.read", "crm.enquiries.manage"]}>
      <Suspense fallback={<PageSkeleton />}>
        <Enquiries searchParams={props.searchParams} />
      </Suspense>
    </RequirePermission>
  );
}
