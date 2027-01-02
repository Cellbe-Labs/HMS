import type { Metadata } from "next";
import { Suspense } from "react";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StayDetail } from "./stay-detail";

export const metadata: Metadata = { title: "Inpatient stay" };

// The id is only known at request time, so it is read inside Suspense.
async function Detail({ params, searchParams }: { params: PageProps<"/ipd/[id]">["params"]; searchParams: PageProps<"/ipd/[id]">["searchParams"] }) {
  const { id } = await params;
  const { tab, next } = await searchParams;
  return <StayDetail id={id} tab={typeof tab === "string" ? tab : undefined} next={typeof next === "string" ? next : undefined} />;
}

export default function Page({ params, searchParams }: PageProps<"/ipd/[id]">) {
  return (
    <RequirePermission anyOf={["ipd.read", "ipd.list.read"]}>
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}
