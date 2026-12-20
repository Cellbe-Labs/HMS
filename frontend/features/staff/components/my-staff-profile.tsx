"use client";

import { Card } from "@/shared/components/card";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { PanelLoader } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { Alert } from "@/shared/components/alert";
import { formatDay, formatPhone } from "@/shared/lib/format";
import { useMyStaffProfile } from "../hooks/use-staff";
import { STAFF_TYPE_LABELS, type StaffProfile, type StaffType } from "../types";
import { StaffFeesCard } from "./staff-fees-card";
import { StaffLeaveCard } from "./staff-leave-card";
import { StaffScheduleCard } from "./staff-schedule-card";

const formatHprId = (id: string) => id.replace(/^(\d{2})(\d{4})(\d{4})(\d{4})$/, "$1-$2-$3-$4");

// Clinical staff hold a council or board registration; doctors also have an ABDM HPR ID.
const REGISTERED: ReadonlySet<StaffType> = new Set(["DOCTOR", "NURSE", "TECHNICIAN", "PHARMACIST"]);

const REGISTRATION_LABEL: Partial<Record<StaffType, string>> = {
  DOCTOR: "Medical council reg. no.",
  NURSE: "Nursing council reg. no.",
  PHARMACIST: "Pharmacy council reg. no.",
  TECHNICIAN: "Registration no.",
};

function ProfileDetails({ s }: { s: StaffProfile }) {
  const registered = REGISTERED.has(s.staffType);
  return (
    <Card title="Staff profile" description="From your staff record. Ask HR or an admin to correct it.">
      <DetailList>
        <DetailRow label="Staff type">
          <span className="flex flex-wrap items-center gap-2">
            {STAFF_TYPE_LABELS[s.staffType]}
            {!s.isActive && <StatusPill tone="neutral">Inactive</StatusPill>}
          </span>
        </DetailRow>
        <DetailRow label="Employee number">{s.staffCode && <span className="font-mono">{s.staffCode}</span>}</DetailRow>
        <DetailRow label="Designation">{s.designation}</DetailRow>
        <DetailRow label="Department">{s.department?.name}</DetailRow>
        {s.staffType === "DOCTOR" && <DetailRow label="Specialty">{s.specialty}</DetailRow>}
        {registered && <DetailRow label="Qualifications">{s.qualifications}</DetailRow>}
        {registered && (
          <DetailRow label={REGISTRATION_LABEL[s.staffType] ?? "Registration no."}>
            {s.registrationNumber && <span className="font-mono">{s.registrationNumber}</span>}
          </DetailRow>
        )}
        {s.staffType === "DOCTOR" && <DetailRow label="ABDM HPR ID">{s.hprId && <span className="font-mono">{formatHprId(s.hprId)}</span>}</DetailRow>}
        <DetailRow label="Work phone">{s.phone && <span className="font-mono">{formatPhone(s.phone)}</span>}</DetailRow>
        <DetailRow label="Work email">{s.email}</DetailRow>
        <DetailRow label="Joined on">{s.joinedOn && formatDay(s.joinedOn)}</DetailRow>
      </DetailList>
    </Card>
  );
}

// On My account: the logged-in person's own staff record, shown by what they do. A doctor sees
// registration, consultation fees and their OPD week; clinical staff see qualifications and
// registration; everyone sees their upcoming leave. Read-only: changes go through HR or an admin.
export function MyStaffProfile() {
  const profile = useMyStaffProfile();

  if (profile.isPending) {
    return (
      <Card title="Staff profile">
        <PanelLoader label="Loading staff profile" />
      </Card>
    );
  }
  if (profile.isError) {
    return <Alert tone="critical" title="Could not load your staff profile">{profile.error.message}</Alert>;
  }
  const s = profile.data;
  if (!s) {
    return (
      <Card title="Staff profile">
        <p className="text-ink-muted">Your login is not linked to a staff profile. Ask an admin to link it if you work here as staff.</p>
      </Card>
    );
  }

  return (
    <>
      <ProfileDetails s={s} />
      {s.staffType === "DOCTOR" && <StaffFeesCard staff={s} canEdit={false} />}
      {s.staffType === "DOCTOR" && <StaffScheduleCard staff={s} canEdit={false} />}
      <StaffLeaveCard staff={s} canEdit={false} />
    </>
  );
}
