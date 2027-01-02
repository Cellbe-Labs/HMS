import type { Metadata } from "next";
import { Suspense } from "react";
import { PatientAppointmentsTab } from "@/features/appointments";
import { BillingTimelineSource, PatientBillingTab, PatientServicesTab } from "@/features/billing";
import { PatientBloodTab } from "@/features/bloodbank";
import { ClinicalRecordTab } from "@/features/emr";
import { IpdClinicalSource, IpdTimelineSource } from "@/features/ipd";
import { LabTimelineSource, PatientLabTab } from "@/features/lab";
import { OpdClinicalSource, OpdTimelineSource, PatientOpdTab } from "@/features/opd";
import { PatientPharmacyTab, PharmacyTimelineSource } from "@/features/pharmacy";
import { PatientImagingTab } from "@/features/radiology";
import { PatientProfilePage, QuickActionLink } from "@/features/patients";
import { AdmitPatientAction } from "./admit-action";
import { PatientLinkTab } from "@/features/portal";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Patient" };

// Records other features add to the patient's timeline; each shows only to roles that may see it.
// Each OPD visit and each stay is one card on the Clinical record tab.
const CLINICAL_SOURCES = [OpdClinicalSource, IpdClinicalSource];

const TIMELINE_SOURCES = [OpdTimelineSource, LabTimelineSource, PharmacyTimelineSource, IpdTimelineSource, BillingTimelineSource];

// The id is only known at request time, so it is read inside Suspense. Other features add
// their tabs to the record; each shows only to roles allowed to see it.
async function Profile({ params }: { params: PageProps<"/patients/[id]">["params"] }) {
  const { id } = await params;
  return (
    <PatientProfilePage
      patientId={id}
      timelineSources={TIMELINE_SOURCES}
      registeredActions={
        <>
          <QuickActionLink permission="appointments.book" href={`/appointments/new?patientId=${id}`} label="Book OPD visit" />
          <QuickActionLink permission="ipd.admit" href={`/ipd/admit?patientId=${id}`} label="Admit" />
        </>
      }
      quickActions={
        <>
          <QuickActionLink permission="appointments.book" href={`/appointments/new?patientId=${id}`} label="Book appointment" />
          <AdmitPatientAction patientId={id} />
          <QuickActionLink permission="billing.bills.create" href={`/billing/new?patientId=${id}`} label="Create bill" />
          <QuickActionLink permission="insurance.read" href={`/insurance/policies?patientId=${id}`} label="Insurance policies" />
        </>
      }
      extraTabs={[
        { key: "clinical", label: "Clinical record", anyPermission: ["opd.visits.list", "ipd.read", "ipd.list.read"], leading: true, content: <ClinicalRecordTab patientId={id} sources={CLINICAL_SOURCES} /> },
        { key: "appointments", label: "Appointments", permission: "appointments.read", content: <PatientAppointmentsTab patientId={id} /> },
        { key: "opd", label: "OPD visits", permission: "opd.visits.list", content: <PatientOpdTab patientId={id} /> },
        { key: "lab", label: "Lab orders", permission: "lab.read", content: <PatientLabTab patientId={id} /> },
        { key: "imaging", label: "Imaging", permission: "radiology.read", content: <PatientImagingTab patientId={id} /> },
        { key: "blood", label: "Blood", permission: "bloodbank.read", content: <PatientBloodTab patientId={id} /> },
        { key: "pharmacy", label: "Pharmacy", permission: "pharmacy.read", content: <PatientPharmacyTab patientId={id} /> },
        { key: "billing", label: "Bills and payments", permission: "billing.read", content: <PatientBillingTab patientId={id} /> },
        { key: "services", label: "Services used", permission: "billing.read", content: <PatientServicesTab patientId={id} /> },
        { key: "link", label: "Patient link", permission: "portal.links.manage", content: <PatientLinkTab patientId={id} /> },
      ]}
    />
  );
}

export default function Page({ params }: PageProps<"/patients/[id]">) {
  return (
    <RequirePermission permission="patients.read">
      <Suspense fallback={<PageSkeleton variant="patient" tabs />}>
        <Profile params={params} />
      </Suspense>
    </RequirePermission>
  );
}
