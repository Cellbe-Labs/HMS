"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useRadiologyOrder } from "../hooks/use-radiology";
import { MODALITY_LABELS } from "../types";

// The released imaging report on paper: findings, impression and any addenda. A report still in
// draft is never printed, so an unverified finding cannot leave the department.
export function RadiologyReportPrintPage({ orderId }: { orderId: string }) {
  const { hospital: session } = useSessionInfo();
  const orderQuery = useRadiologyOrder(orderId);
  const hospitalQuery = useHospital();

  if (orderQuery.isPending || hospitalQuery.isPending) return <PageSkeleton variant="patient" />;
  if (orderQuery.isError) {
    return (
      <Alert tone="critical" title="Could not load the imaging report">
        {orderQuery.error.message}
      </Alert>
    );
  }
  if (hospitalQuery.isError) {
    return (
      <Alert tone="critical" title="Hospital details could not load">
        {hospitalQuery.error.message}
      </Alert>
    );
  }
  const order = orderQuery.data;
  const report = order.report;
  const tz = session.timezone;
  if (order.status !== "VERIFIED" || !report || report.status !== "FINAL") {
    return (
      <Alert tone="info" title="The report is not released yet">
        Only a verified report can be printed.
      </Alert>
    );
  }

  return (
    <PrintLayout hospital={hospitalQuery.data} title="Imaging report" subtitle={`Accession ${order.accessionNumber}`} backHref={`/radiology/orders/${order.id}`} backLabel="Back to imaging order">
      <div className="flex flex-col gap-4 text-[10pt] leading-normal text-ink">
        <div className="grid grid-cols-2 gap-4 border-b border-ink pb-3">
          <div className="flex flex-col gap-0.5">
            <div>
              <span className="font-semibold">Patient: </span>
              <span className="text-[11pt] font-bold">{order.patient.fullName}</span>
            </div>
            <div>
              <span className="font-semibold">MRN: </span>
              <span className="font-mono font-semibold">{order.patient.mrn}</span>
            </div>
            <div>
              <span className="font-semibold">Ref. doctor: </span>
              {order.orderingDoctorName ?? "Self / walk-in"}
            </div>
          </div>
          <div className="flex flex-col gap-0.5 text-right">
            <div>
              <span className="font-semibold">Study: </span>
              {order.studyName} ({MODALITY_LABELS[order.modality]})
            </div>
            {order.bodyPart && (
              <div>
                <span className="font-semibold">Body part: </span>
                {order.bodyPart}
              </div>
            )}
            <div>
              <span className="font-semibold">Performed: </span>
              <span className="font-mono">{formatDateTime(order.performedAt, tz)}</span>
            </div>
            <div>
              <span className="font-semibold">Reported: </span>
              <span className="font-mono">{formatDateTime(report.verifiedAt, tz)}</span>
            </div>
          </div>
        </div>
        {report.critical && <div className="border-2 border-ink p-2 text-center font-bold uppercase tracking-wider">Critical finding: immediate clinical attention required</div>}
        {order.clinicalNotes && (
          <div>
            <h3 className="font-bold uppercase">Clinical notes</h3>
            <p className="whitespace-pre-wrap">{order.clinicalNotes}</p>
          </div>
        )}
        <div>
          <h3 className="font-bold uppercase">Findings</h3>
          <p className="whitespace-pre-wrap">{report.findings}</p>
        </div>
        <div>
          <h3 className="font-bold uppercase">Impression</h3>
          <p className="whitespace-pre-wrap font-semibold">{report.impression}</p>
        </div>
        {order.addenda.map((a) => (
          <div key={a.id} className="border-t border-border pt-2">
            <h3 className="font-bold">
              Addendum, <span className="font-mono">{formatDateTime(a.addedAt, tz)}</span>
            </h3>
            <p className="whitespace-pre-wrap">{a.text}</p>
            {a.reason && <p className="text-[8pt] text-ink-muted">Reason: {a.reason}</p>}
          </div>
        ))}
        <div className="mt-12 grid grid-cols-2 pt-6">
          <div className="flex flex-col items-center text-center">
            <div className="mb-1 w-48 border-b border-ink" />
            <div className="font-bold">{report.reportedBy?.name ?? "Radiologist"}</div>
            <div className="text-[8.5pt] text-ink-muted">Reported</div>
          </div>
          <div className="flex flex-col items-center text-center">
            <div className="mb-1 w-48 border-b border-ink" />
            <div className="font-bold">{report.verifiedBy?.name ?? "Radiologist"}</div>
            <div className="text-[8.5pt] text-ink-muted">Verified</div>
          </div>
        </div>
      </div>
    </PrintLayout>
  );
}
