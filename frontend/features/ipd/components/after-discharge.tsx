'use client';

import Link from 'next/link';
import { buttonClass } from '@/shared/components/button';
import { usePermission } from '@/shared/hooks/use-permission';
import type { IpdAdmissionDetail } from '../types';

// One place to print what the patient takes home.
export function AfterDischarge({ admission }: { admission: IpdAdmissionDetail }) {
  const canSeeBill = usePermission('billing.read');
  return (
    <section aria-label="Papers for the patient" className="flex flex-col gap-2">
      <h3 className="text-label font-semibold">Papers for the patient</h3>
      <div className="flex flex-wrap gap-2">
        {admission.dischargeSummary && (
          <Link href={`/ipd/${admission.id}/summary/print`} className={buttonClass('primary', 'md')}>
            Print summary
          </Link>
        )}
        {canSeeBill && admission.billId && (
          <Link href={`/billing/${admission.billId}/print`} className={buttonClass('secondary', 'md')}>
            Print bill
          </Link>
        )}
      </div>
    </section>
  );
}
