"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { useSessionInfo } from "@/shared/lib/session-context";
import { Alert } from "./alert";
import { buttonClass } from "./button";

interface RequirePermissionProps {
  // One permission, or `anyOf` to let in anyone holding at least one of several.
  permission?: string;
  anyOf?: string[];
  children: ReactNode;
  // What to show without the permission. Default: an explanation, for whole pages.
  // Pass null to hide a section of a page silently.
  fallback?: ReactNode;
}

// Shows a plain explanation instead of a screen of failed requests. Never names a permission.
// It also starts the page afresh when reached by a link: Next keeps visited pages alive, so a form
// would otherwise come back with the last patient and picks still in it. Back and Forward restore.
export function RequirePermission({ permission, anyOf, children, fallback }: RequirePermissionProps) {
  const { permissions } = useSessionInfo();
  const { bfcacheId } = useRouter();
  const needed = anyOf ?? (permission ? [permission] : []);
  const allowed = needed.some((p) => permissions.has(p));
  if (allowed) return <Fragment key={bfcacheId}>{children}</Fragment>;
  if (fallback !== undefined) return <>{fallback}</>;
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert tone="info" title="Only an admin can open this page">
        If you need it, ask an admin.
      </Alert>
      <Link href="/dashboard" className={buttonClass("secondary")}>
        Go to home
      </Link>
    </div>
  );
}
