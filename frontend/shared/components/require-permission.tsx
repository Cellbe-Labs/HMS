"use client";

import type { ReactNode } from "react";
import { useSessionInfo } from "@/shared/lib/session-context";
import { Alert } from "./alert";

interface RequirePermissionProps {
  // One permission, or `anyOf` to let in anyone holding at least one of several.
  permission?: string;
  anyOf?: string[];
  children: ReactNode;
  // What to show without the permission. Default: an explanation, for whole pages.
  // Pass null to hide a section of a page silently.
  fallback?: ReactNode;
}

// Shows a plain explanation instead of a screen of failed requests.
export function RequirePermission({ permission, anyOf, children, fallback }: RequirePermissionProps) {
  const { permissions } = useSessionInfo();
  const needed = anyOf ?? (permission ? [permission] : []);
  const allowed = needed.some((p) => permissions.has(p));
  if (allowed) return <>{children}</>;
  if (fallback !== undefined) return <>{fallback}</>;
  return (
    <Alert tone="info" title="You don't have access to this page">
      Ask an admin to give your role the &ldquo;{needed.join("\u201d or \u201c")}&rdquo; permission if you need it.
    </Alert>
  );
}
