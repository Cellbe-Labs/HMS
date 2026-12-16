"use client";

import Link from "next/link";
import { buttonClass } from "@/shared/components/button";
import { usePermission } from "@/shared/hooks/use-permission";

// A shortcut under the patient banner, shown only to roles with the permission (the API still enforces it).
export function QuickActionLink({ permission, href, label }: { permission: string; href: string; label: string }) {
  const allowed = usePermission(permission);
  if (!allowed) return null;
  return (
    <Link href={href} className={buttonClass("secondary", "sm")}>
      {label}
    </Link>
  );
}
