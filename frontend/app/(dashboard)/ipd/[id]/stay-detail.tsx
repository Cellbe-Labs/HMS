"use client";

import Link from "next/link";
import { AdmissionDetailPage, stayTabFrom } from "@/features/ipd";
import { AdmissionDietPage } from "@/features/diet";
import { MedicineSuggestions } from "@/features/pharmacy";
import { PatientLabTab, useLabOrders, type LabOrderSummary } from "@/features/lab";
import { AdmissionHandoverPage, IntakeOutputPage } from "@/features/nursing";
import { VitalsTab } from "@/features/patients";
import { PatientImagingTab, useRadiologyOrders } from "@/features/radiology";
import { buttonClass } from "@/shared/components/button";
import { RequirePermission } from "@/shared/components/require-permission";
import { usePermission } from "@/shared/hooks/use-permission";

const LAB_DONE: LabOrderSummary["status"][] = ["VERIFIED", "CANCELLED"];

// Lab and imaging orders of this stay not yet resulted. Null when the role cannot see them
// (the API still decides at discharge) or while loading.
function usePendingTests(admission: { patientId: string; admittedAt: string }): number | null {
  const canLab = usePermission("lab.read");
  const canImaging = usePermission("radiology.read");
  const since = Date.parse(admission.admittedAt);
  const lab = useLabOrders({ page: 1, pageSize: 100, patientId: admission.patientId }, { enabled: canLab });
  const imaging = useRadiologyOrders({ page: 1, pageSize: 100, patientId: admission.patientId, status: "OPEN" }, { enabled: canImaging });
  if (!canLab && !canImaging) return null;
  if ((canLab && !lab.data) || (canImaging && !imaging.data)) return null;
  const labPending = canLab
    ? (lab.data?.data ?? []).filter((o) => Date.parse(o.createdAt) >= since && !LAB_DONE.includes(o.status)).length
    : 0;
  const imagingPending = canImaging
    ? (imaging.data?.data ?? []).filter((o) => Date.parse(o.createdAt) >= since).length
    : 0;
  return labPending + imagingPending;
}

// Client component: the render props below are functions, which a server page cannot pass down.
export function StayDetail({ id, tab, next }: { id: string; tab?: string; next?: string }) {
  // After an order is saved the order page returns here, on the tab that shows it.
  const canNursing = usePermission("nursing.read");
  const canDiet = usePermission("diet.read");
  const back = encodeURIComponent(`/ipd/${id}?tab=results`);
  return (<AdmissionDetailPage
      id={id}
      usePendingTests={usePendingTests}
      medicineSuggestions={(listId, search) => <MedicineSuggestions id={listId} search={search} />}
      initialTab={stayTabFrom(tab)}
      handover={canNursing ? (a) => <AdmissionHandoverPage admissionId={a.id} embedded /> : undefined}
      intake={canNursing ? (a) => <IntakeOutputPage admissionId={a.id} embedded /> : undefined}
      diet={canDiet ? (a) => <AdmissionDietPage admissionId={a.id} embedded /> : undefined}
      orders={() => (
        <>
          <RequirePermission permission="lab.orders.create" fallback={null}>
            <Link href={`/lab/orders/new?returnTo=${back}`} className={buttonClass("secondary", "md")}>
              Order lab tests
            </Link>
          </RequirePermission>
          <RequirePermission permission="radiology.orders.create" fallback={null}>
            <Link href={`/radiology/orders/new?returnTo=${back}`} className={buttonClass("secondary", "md")}>
              Order imaging
            </Link>
          </RequirePermission>
        </>
      )}
      vitals={(admission) => (
        <RequirePermission permission="patients.vitals.read" fallback={<p className="text-label text-ink-muted">Your role cannot see vitals.</p>}>
          <VitalsTab
            patientId={admission.patientId}
            recordOnOpen={tab === "vitals"}
            next={next ? { href: `/ipd/${next}?tab=vitals&next=` } : undefined}
          />
        </RequirePermission>
      )}
      investigations={(admission) => (
        <div className="flex flex-col gap-6">
          {admission.status === "ADMITTED" && (
            <div className="flex flex-wrap gap-2">
              <RequirePermission permission="lab.orders.create" fallback={null}>
                <Link href={`/lab/orders/new?returnTo=${back}`} className={buttonClass("secondary", "md")}>
                  Order lab tests
                </Link>
              </RequirePermission>
              <RequirePermission permission="radiology.orders.create" fallback={null}>
                <Link href={`/radiology/orders/new?returnTo=${back}`} className={buttonClass("secondary", "md")}>
                  Order imaging
                </Link>
              </RequirePermission>
            </div>
          )}
          <section aria-label="Lab orders" className="flex flex-col gap-2">
            <h2 className="text-section-title">Lab orders</h2>
            <RequirePermission permission="lab.read" fallback={<p className="text-label text-ink-muted">Your role cannot see lab orders.</p>}>
              <PatientLabTab patientId={admission.patientId} />
            </RequirePermission>
          </section>
          <section aria-label="Imaging orders" className="flex flex-col gap-2">
            <h2 className="text-section-title">Imaging orders</h2>
            <RequirePermission permission="radiology.read" fallback={<p className="text-label text-ink-muted">Your role cannot see imaging orders.</p>}>
              <PatientImagingTab patientId={admission.patientId} />
            </RequirePermission>
          </section>
        </div>
      )}
    />
  );
}
