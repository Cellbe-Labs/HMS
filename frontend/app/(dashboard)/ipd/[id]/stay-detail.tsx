"use client";

import Link from "next/link";
import { AdmissionDetailPage, stayTabFrom } from "@/features/ipd";
import { PatientLabTab } from "@/features/lab";
import { VitalsTab } from "@/features/patients";
import { PatientImagingTab } from "@/features/radiology";
import { buttonClass } from "@/shared/components/button";
import { RequirePermission } from "@/shared/components/require-permission";

// Client component: the render props below are functions, which a server page cannot pass down.
export function StayDetail({ id, tab, next }: { id: string; tab?: string; next?: string }) {
  // After an order is saved the order page returns here, on the tab that shows it.
  const back = encodeURIComponent(`/ipd/${id}?tab=results`);
  return (<AdmissionDetailPage
      id={id}
      initialTab={stayTabFrom(tab)}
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
          <RequirePermission permission="diet.orders.manage" fallback={null}>
            <Link href={`/diet/admissions/${id}`} className={buttonClass("secondary", "md")}>
              Diet order
            </Link>
          </RequirePermission>
        </>
      )}
      vitals={(admission) => (
        <RequirePermission permission="patients.read" fallback={<p className="text-label text-ink-muted">Your role cannot see vitals.</p>}>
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
