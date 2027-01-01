"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/shared/components/alert";
import { BackButton } from "@/shared/components/back-button";
import { buttonClass } from "@/shared/components/button";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { toast } from "@/shared/lib/toast";
import { PatientHeader } from "@/features/patients";
import { useEnterResults, useLabOrder } from "../hooks/use-lab";
import { LAB_ORDER_STATUS_INFO } from "../types";
import { ResultsEntryForm } from "./results-entry-form";

// Enter results on a page of their own: one card per test, a report upload at the top to fill the
// boxes, and a Save bar that stays in view. Results not known yet can be added later.
export function ResultsEntryPage({ orderId }: { orderId: string }) {
  const router = useRouter();
  const orderQuery = useLabOrder(orderId);
  const enter = useEnterResults();
  const back = `/lab/orders/${orderId}`;

  if (orderQuery.isPending) return <PageSkeleton variant="patient" />;
  if (orderQuery.isError) {
    return (
      <Alert tone="critical" title="Could not load lab order">
        {orderQuery.error.message}
      </Alert>
    );
  }
  const order = orderQuery.data;
  const open = order.status === "COLLECTED" || order.status === "RESULT_ENTERED";
  const info = LAB_ORDER_STATUS_INFO[order.status];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <PatientHeader patientId={order.patientId} />
      <div className="flex flex-wrap items-center gap-3">
        <BackButton fallback={back} />
        <div className="min-w-0 flex-1">
          <h1 className="text-page-title">{order.status === "RESULT_ENTERED" ? "Edit results" : "Enter results"}</h1>
          <p className="text-label text-ink-muted">
            <span className="font-mono">{order.orderNumber}</span> · fill in the results you have, and add the rest later
          </p>
        </div>
        <StatusPill tone={info.tone}>{info.label}</StatusPill>
      </div>

      {!open ? (
        <Alert tone="info" title="Results cannot be entered now">
          Results are entered after the sample is collected and before the order is verified.{" "}
          <Link className={buttonClass("secondary", "sm")} href={back}>
            Back to the order
          </Link>
        </Alert>
      ) : (
        <>
          {enter.error && (
            <Alert tone="critical" title="Could not save the results">
              {enter.error.message}
            </Alert>
          )}
          <ResultsEntryForm
            order={order}
            onCancel={() => router.push(back)}
            isSubmitting={enter.isPending}
            onSubmit={(results) =>
              enter.mutate(
                { id: order.id, version: order.version, body: { results } },
                {
                  onSuccess: () => {
                    toast("Results saved");
                    router.push(back);
                  },
                },
              )
            }
          />
        </>
      )}
    </div>
  );
}
