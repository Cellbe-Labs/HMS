"use client";

import { Users } from "lucide-react";
import { CountUp } from "@/shared/components/count-up";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { useDashboardSummary } from "@/features/reports";

// Home page card: how many logins are active. Only for roles that can read users.
function UserCount() {
  const summary = useDashboardSummary();
  const total = summary.data?.users?.activeTotal;
  return (
    <StatCard
      label="Users"
      icon={Users}
      href="/settings/users"
      loading={summary.isPending}
      value={total !== undefined ? <CountUp value={total} /> : "—"}
      meta="Active logins"
    />
  );
}

export function UserCountStat() {
  return usePermission("users.read") ? <UserCount /> : null;
}
