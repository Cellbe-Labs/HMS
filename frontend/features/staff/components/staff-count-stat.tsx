"use client";

import { Stethoscope } from "lucide-react";
import { CountUp } from "@/shared/components/count-up";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { useStaffList } from "../hooks/use-staff";

// Home page card: how many staff are active. A head count for HR and management, not for every
// role that looks up a doctor's schedule.
function StaffCount() {
  const staff = useStaffList({ page: 1, pageSize: 1, isActive: true });
  return (
    <StatCard
      label="Active staff"
      icon={Stethoscope}
      href="/staff"
      loading={staff.isPending}
      value={staff.data ? <CountUp value={staff.data.meta.total} /> : "—"}
      meta="Doctors, nurses and others"
    />
  );
}

export function StaffCountStat() {
  const canRead = usePermission("staff.read");
  const manages = usePermission("staff.manage");
  const reports = usePermission("reports.read");
  const mis = usePermission("mis.read");
  return canRead && (manages || reports || mis) ? <StaffCount /> : null;
}
