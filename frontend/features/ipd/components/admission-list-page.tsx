'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Plus, RefreshCw, UserCheck, Users } from 'lucide-react';
import { useMyStaffProfile } from '@/features/staff';
import { Alert } from '@/shared/components/alert';
import { Button, buttonClass } from '@/shared/components/button';
import { DataTable, type Column } from '@/shared/components/data-table';
import { PageHeader } from '@/shared/components/page-header';
import { SearchInput } from '@/shared/components/search-input';
import { StatCard } from '@/shared/components/stat-card';
import { useDebouncedValue } from '@/shared/hooks/use-debounced-value';
import { formatDateTime } from '@/shared/lib/format';
import { usePermission } from '@/shared/hooks/use-permission';
import { useSessionInfo } from '@/shared/lib/session-context';
import { StatusPill } from '@/shared/components/status-pill';
import { useAdmissions, useAdmissionsSummary } from '../hooks/use-ipd';
import type { IpdAdmissionStatus, IpdAdmissionSummary } from '../types';

export function AdmissionListPage() {
  const { hospital } = useSessionInfo();
  const [statusFilter, setStatusFilter] = useState<'ALL' | IpdAdmissionStatus>('ADMITTED');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  const canAdmit = usePermission('ipd.admit');
  const canIssuePass = usePermission('frontdesk.visitors.manage');

  // A doctor starts on their own patients; "All patients" is their choice.
  const mine = useMyStaffProfile();
  const myDoctorId = mine.data?.staffType === 'DOCTOR' ? mine.data.id : '';
  const [scope, setScope] = useState<'MINE' | 'ALL'>('MINE');
  const doctorId = scope === 'MINE' ? myDoctorId : '';

  const term = useDebouncedValue(search.trim());
  const { admissions, total, busy, loading, error, refresh } = useAdmissions({
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    doctorId: doctorId || undefined,
    search: term || undefined,
    page,
    pageSize: PAGE_SIZE,
  }, { enabled: !mine.isPending });
  // The counts are for the whole hospital, whatever the list below is filtered to: one row
  // each is enough, the total comes with it.
  const { summary, loading: summaryLoading } = useAdmissionsSummary();

  const columns: Column<IpdAdmissionSummary>[] = [
    {
      key: 'patient',
      header: 'Patient',
      cell: (r: IpdAdmissionSummary) => (
        <Link href={`/ipd/${r.id}`} className="font-semibold text-primary hover:underline">
          {r.patientName}
        </Link>
      ),
    },
    {
      key: 'admittedAt',
      header: 'Admitted',
      cell: (r: IpdAdmissionSummary) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(r.admittedAt, hospital.timezone)}</span>,
    },
    {
      key: 'bed',
      header: 'Bed',
      cell: (r: IpdAdmissionSummary) => (
        <div>
          <span className="font-medium text-ink">{r.bedCode}</span>
          <p className="text-xs text-ink-muted">{r.wardName}</p>
        </div>
      ),
    },
    {
      key: 'doctor',
      header: 'Doctor',
      cell: (r: IpdAdmissionSummary) => <span className="text-sm text-ink">{r.admittingDoctorName}</span>,
    },
    {
      key: 'reason',
      header: 'Reason',
      cell: (r: IpdAdmissionSummary) => <span className="line-clamp-1 text-sm text-ink-muted">{r.reason}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r: IpdAdmissionSummary) => (
        <StatusPill tone={r.status === 'ADMITTED' ? 'success' : 'neutral'}>
          {r.status === 'ADMITTED' ? 'Admitted' : 'Discharged'}
        </StatusPill>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (r: IpdAdmissionSummary) => (
        <span className="flex flex-wrap justify-end gap-1">
          {canIssuePass && r.status === 'ADMITTED' && (
            <Link href={`/frontdesk/visitors?patient=${r.patientId}`} className={buttonClass('ghost', 'sm')}>
              Issue pass
            </Link>
          )}
          <Link href={`/ipd/${r.id}`} className={buttonClass('ghost', 'sm')}>
            Open
          </Link>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admitted patients"
        description="Who is admitted, their notes and medicines, and discharge"
        actions={
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => refresh()}>
              <RefreshCw className="mr-2 size-4" />
              Refresh
            </Button>
            {canAdmit && (
              <Link href="/ipd/admit" className={buttonClass('primary', 'md')}>
                <Plus className="mr-2 inline size-4" />
                Admit patient
              </Link>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          label="Admitted now"
          value={summary?.admitted ?? 0}
          loading={summaryLoading}
          meta="Patients in a bed"
          icon={Users}
        />
        <StatCard
          label="Discharged"
          value={summary?.discharged ?? 0}
          loading={summaryLoading}
          meta="Completed inpatient stays"
          icon={UserCheck}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            label="Search admissions"
            placeholder="Patient, MRN or admission number"
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
          />

          {myDoctorId && (
            <div role="group" aria-label="Whose patients" className="flex rounded-md border border-border p-1">
              {(['MINE', 'ALL'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={scope === s}
                  onClick={() => {
                    setScope(s);
                    setPage(1);
                  }}
                  className={`rounded px-3 py-1 text-xs font-medium transition-colors ${scope === s ? 'bg-primary text-on-primary' : 'text-ink-muted hover:text-ink'}`}
                >
                  {s === 'MINE' ? 'My patients' : 'All patients'}
                </button>
              ))}
            </div>
          )}

          <div className="flex rounded-md border border-border p-1">
            {(['ADMITTED', 'DISCHARGED', 'ALL'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setStatusFilter(s);
                  setPage(1);
                }}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                  statusFilter === s ? 'bg-primary text-on-primary' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {s === 'ALL' ? 'All stays' : s === 'ADMITTED' ? 'Admitted' : 'Discharged'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <Alert tone="critical" title="Admissions could not load">
          {error}
        </Alert>
      ) : (
        <DataTable
          columns={columns}
          rows={admissions}
          rowKey={(r) => r.id}
          loading={loading}
          busy={busy}
          emptyMessage="No admissions match."
          pagination={{ page, pageSize: PAGE_SIZE, total, onPageChange: setPage }}
        />
      )}

    </div>
  );
}
