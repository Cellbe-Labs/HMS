"use client";

import { PackageSearch } from "lucide-react";
import { CountUp } from "@/shared/components/count-up";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { useItems } from "../hooks/use-inventory";

// Staff home card: how many store items are at or below their reorder level. For whoever buys
// or approves stock; a ward that only raises indents has nothing to do with it.
function LowStockCount() {
  const items = useItems({ page: 1, pageSize: 1, isActive: true, lowStock: true });
  const total = items.data?.meta.total;
  return (
    <StatCard
      label="Low stock"
      icon={PackageSearch}
      href="/inventory/items"
      loading={items.isPending}
      value={items.data ? <CountUp value={items.data.meta.total} /> : "—"}
      meta={total === 0 ? "Everything above its reorder level" : "Store items to reorder"}
    />
  );
}

export function LowStockStat() {
  const canRead = usePermission("inventory.read");
  const buys = usePermission("inventory.purchases.create");
  const approves = usePermission("inventory.po.approve");
  return canRead && (buys || approves) ? <LowStockCount /> : null;
}
