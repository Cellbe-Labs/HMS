import type { Metadata } from "next";
import { Suspense } from "react";
import { ReceiveMedicinesPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Receive medicines" };

// ?orderId= starts the lines from a purchase order; it is only known at request time.
async function Receive({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orderId } = await searchParams;
  return <ReceiveMedicinesPage orderId={typeof orderId === "string" && orderId ? orderId : undefined} />;
}

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <RequirePermission permission="pharmacy.purchases.create">
      <Suspense fallback={<PageSkeleton />}>
        <Receive searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}
