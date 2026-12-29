"use client";

import { BarChart3, ChevronRight } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/shared/components/page-header";
import { REPORTS, reportHref, type ReportDefinition } from "./report-config";

const GROUPS: ReportDefinition["group"][] = ["Stock", "Sales and purchases", "Tax and compliance", "Cash", "Lists"];

// Every pharmacy report in one place, grouped by what it is for. Each opens as a table with
// filters, and has a print view and a CSV export.
export function ReportHubPage() {
  return (
    <>
      <PageHeader title="Pharmacy reports" description="Stock, sales, GST, scheduled drugs and day-end, with print and CSV for each" />
      <div className="flex flex-col gap-6">
        {GROUPS.map((group) => (
          <section key={group} aria-label={group} className="flex flex-col gap-2">
            <h2 className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">{group}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {REPORTS.filter((r) => r.group === group).map((r) => (
                <li key={r.key}>
                  <Link href={reportHref(r.key, r.defaults ?? {})} className="flex h-full items-start gap-3 rounded-md border border-border bg-surface p-4 hover:border-border-strong">
                    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill bg-primary-soft text-primary">
                      <BarChart3 size={18} strokeWidth={1.75} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium text-ink">{r.title}</span>
                      <span className="text-caption text-ink-muted">{r.description}</span>
                    </span>
                    <ChevronRight size={16} aria-hidden className="mt-1 shrink-0 text-ink-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
