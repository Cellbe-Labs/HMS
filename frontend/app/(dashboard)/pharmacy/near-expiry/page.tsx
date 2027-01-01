import type { Metadata } from "next";
import { Suspense } from "react";
import { NearExpiryPage } from "@/features/pharmacy";
import { PageSkeleton } from "@/shared/components/skeleton";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Near-expiry stock" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <Suspense fallback={<PageSkeleton />}>
        <NearExpiryPage />
      </Suspense>
    </RequirePermission>
  );
}
