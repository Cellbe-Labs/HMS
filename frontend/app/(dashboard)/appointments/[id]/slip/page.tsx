import type { Metadata } from "next";
import { Suspense } from "react";
import { TokenSlipPage } from "@/features/appointments";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Token slip" };

async function Slip({ params }: { params: PageProps<"/appointments/[id]/slip">["params"] }) {
  const { id } = await params;
  return <TokenSlipPage appointmentId={id} />;
}

export default function Page({ params }: PageProps<"/appointments/[id]/slip">) {
  return (
    <RequirePermission permission="appointments.read">
      <Suspense fallback={<PageSkeleton />}>
        <Slip params={params} />
      </Suspense>
    </RequirePermission>
  );
}
