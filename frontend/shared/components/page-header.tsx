import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import Link from "next/link";
import { BackButton } from "./back-button";

export interface Crumb {
  label: string;
  href?: string;
}

// Page title row: Back, title, a short context line, and the one primary action on the right.
// `backHref` makes Back go to a fixed page instead of the last one viewed; `breadcrumb` shows the trail above.
export function PageHeader({ title, description, actions, backHref, breadcrumb }: { title: string; description?: string; actions?: ReactNode; backHref?: string; breadcrumb?: Crumb[] }) {
  return (
    <div className="flex flex-col gap-1">
      {breadcrumb && (
        <nav aria-label="Breadcrumb" className="text-label text-ink-muted">
          <ol className="flex flex-wrap items-center gap-1">
            {breadcrumb.map((c, i) => (
              <li key={c.label} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden>&gt;</span>}
                {c.href ? (
                  <Link href={c.href} className="hover:text-ink hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span aria-current="page">{c.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {backHref ? (
          <Link
            href={backHref}
            aria-label="Back"
            title="Back"
            className="-ml-2 grid size-9 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-ink print:hidden"
          >
            <ArrowLeft size={20} aria-hidden />
          </Link>
        ) : (
          <BackButton fallback="/dashboard" className="-ml-2" />
        )}
        <h1 className="text-page-title">{title}</h1>
        {description && <span className="text-ink-muted">{description}</span>}
        {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
