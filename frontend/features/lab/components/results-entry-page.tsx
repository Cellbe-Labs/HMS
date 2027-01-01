"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/shared/components/alert";
import { PageHeader } from "@/shared/components/page-header";
import { buttonClass } from "@/shared/components/button";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { PatientHeader } from "@/features/patients";
import { useEnterResults, useLabOrder } from "../hooks/use-lab";
import { LAB_ORDER_STATUS_INFO, LAB_SAMPLE_TYPE_LABELS, LAB_SOURCE_LABELS, type LabSampleType } from "../types";
import { ResultsEntryForm } from "./results-entry-form";
import { LabReportsCard } from "./lab-reports-card";

// Enter results on a page of their own: one card per test, a report upload at the top to fill the
// boxes, and a Save bar that stays in view. Results not known yet can be added later.
export function ResultsEntryPage({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { hospital } = useSessionInfo();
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
  const sample = order.samples[0];

  return (
    <div className="space-y-6">
      <PatientHeader patientId={order.patientId} />
      <PageHeader
        title={order.status === "RESULT_ENTERED" ? "Edit results" : "Enter results"}
        description={`${order.orderNumber} · ordered ${formatDateTime(order.createdAt, hospital.timezone)} · ${LAB_SOURCE_LABELS[order.source] ?? order.source}`}
        actions={
          <div className="flex items-center gap-2">
            <StatusPill tone={info.tone}>{info.label}</StatusPill>
            <Link href={back} className={buttonClass("secondary", "md")}>
              Back to order
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-surface p-5 md:grid-cols-2">
        <div>
          <div className="text-caption font-semibold uppercase text-ink-muted">Ordered by</div>
          <div className="mt-1 text-body text-ink">{order.orderingDoctorName || "No doctor (walk-in)"}</div>
        </div>
        <div>
          <div className="text-caption font-semibold uppercase text-ink-muted">Sample</div>
          {sample ? (
            <div className="mt-1 space-y-0.5">
              <div className="text-body text-ink">
                {LAB_SAMPLE_TYPE_LABELS[sample.sampleType as LabSampleType] ?? sample.sampleType}
                <span className="ml-2 font-mono text-label text-ink-muted">{sample.sampleNumber}</span>
              </div>
              <div className="text-caption text-ink-muted">
                Collected {formatDateTime(sample.collectedAt, hospital.timezone)} by {sample.collectedBy?.name ?? "staff"}
              </div>
            </div>
          ) : (
            <div className="mt-1 text-label text-ink-muted">Not collected yet.</div>
          )}
        </div>
      </div>

      <LabReportsCard orderId={order.id} canUpload={open} />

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
