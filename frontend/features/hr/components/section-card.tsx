import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// A titled section of the My attendance page: a Lucide icon in a soft teal circle beside the title,
// a short description, an optional action on the right. Border, not shadow (design system).
export function SectionCard({ icon: Icon, title, description, action, children }: { icon: LucideIcon; title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-pill bg-primary-soft text-primary">
            <Icon size={20} strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h2 className="text-section-title">{title}</h2>
            {description && <p className="text-label text-ink-muted">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
