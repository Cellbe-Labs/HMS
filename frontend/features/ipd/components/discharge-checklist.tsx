'use client';

import type { ReactNode } from 'react';
import { StatusPill } from '@/shared/components/status-pill';

export interface PendingTests {
  /** Lab and imaging orders of this stay not yet resulted. null while unknown. */
  count: number | null;
}

export interface ChecklistItem {
  key: string;
  label: string;
  done: boolean;
  /** Short word shown in the pill, for example "Signed" or "2 pending". */
  status: string;
  /** Where to go to finish it; omitted when the item is done. */
  action?: ReactNode;
}

// What is still to do before the patient can leave. Each unfinished item says where to fix it.
export function DischargeChecklist({ items }: { items: ChecklistItem[] }) {
  return (
    <ul aria-label="Before discharge" className="grid gap-2 text-body">
      {items.map((item) => (
        <li key={item.key} className="flex flex-wrap items-center justify-between gap-2">
          <span>{item.label}</span>
          <span className="flex items-center gap-2">
            {!item.done && item.action}
            <StatusPill tone={item.done ? 'success' : 'warning'}>{item.status}</StatusPill>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function checklistReady(items: ChecklistItem[]): boolean {
  return items.every((item) => item.done);
}
