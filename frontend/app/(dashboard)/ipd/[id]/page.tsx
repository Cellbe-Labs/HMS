import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AdmissionDetailPage } from "@/features/ipd";
import { PatientLabTab } from "@/features/lab";
import { VitalsTab } from "@/features/patients";
import { PatientImagingTab } from "@/features/radiology";
import { buttonClass } from "@/shared/components/button";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Inpatient stay" };

// The id is only known at request time, so it is read inside Suspense.
async function Detail({ params }: { params: PageProps<"/ipd/[id]">["params"] }) {
  const { id } = await params;
  // Lab and imaging orders of this stay, composed here so the IPD feature never imports them.
  return (
    <AdmissionDetailPage
      id={id}
      orders={() => (
        <>
          <RequirePermission permission="lab.orders.create" fallback={null}>
            <Link href="/lab/orders/new" className={buttonClass("secondary", "md")}>
              Order lab tests
            </Link>
          </RequirePermission>
          <RequirePermission permission="radiology.orders.create" fallback={null}>
            <Link href="/radiology/orders/new" className={buttonClass("secondary", "md")}>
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
          <VitalsTab patientId={admission.patientId} />
        </RequirePermission>
      )}
      investigations={(admission) => (
        <div className="flex flex-col gap-6">
          {admission.status === "ADMITTED" && (
            <div className="flex flex-wrap gap-2">
              <RequirePermission permission="lab.orders.create" fallback={null}>
                <Link href="/lab/orders/new" className={buttonClass("secondary", "md")}>
                  Order lab tests
                </Link>
              </RequirePermission>
              <RequirePermission permission="radiology.orders.create" fallback={null}>
                <Link href="/radiology/orders/new" className={buttonClass("secondary", "md")}>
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

export default function Page({ params }: PageProps<"/ipd/[id]">) {
  return (
    <RequirePermission permission="ipd.read">
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <Detail params={params} />
      </Suspense>
    </RequirePermission>
  );
}
