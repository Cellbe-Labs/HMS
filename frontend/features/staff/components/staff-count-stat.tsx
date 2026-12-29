"use client";

import { Stethoscope } from "lucide-react";
import { CountUp } from "@/shared/components/count-up";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { useDashboardSummary } from "@/features/reports";

// Home page card: how many staff are active. A head count for HR and management, not for every
// role that looks up a doctor's schedule.
function StaffCount() {
  const summary = useDashboardSummary();
  const total = summary.data?.staff?.activeTotal;
  return (
    <StatCard
      label="Active staff"
      icon={Stethoscope}
      href="/staff"
      loading={summary.isPending}
      value={total !== undefined ? <CountUp value={total} /> : "—"}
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
