import type { Metadata } from "next";
import { Suspense } from "react";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";
import { AdmitFromQuery } from "./admit-from-query";

export const metadata: Metadata = { title: "Admit patient" };

export default function Page() {
  return (
    <RequirePermission permission="ipd.admit">
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <AdmitFromQuery />
      </Suspense>
    </RequirePermission>
  );
}
