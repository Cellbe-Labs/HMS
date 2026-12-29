import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ipdApi } from '../api/ipd-api';
import { useAdmissionsSummary, useDischarge } from './use-ipd';

// The header counts must move as soon as a stay changes, not on the next poll.
describe('IPD and bed summaries refresh after a stay changes', () => {
  it('invalidates the admissions and bed board summaries when a discharge succeeds', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    vi.spyOn(ipdApi, 'discharge').mockResolvedValue({ data: {} } as never);
    const spy = vi.spyOn(ipdApi, 'admissionsSummary').mockResolvedValue({ data: { admitted: 1 } } as never);
    const summary = renderHook(() => useAdmissionsSummary(), { wrapper });
    await vi.waitFor(() => expect(summary.result.current.loading).toBe(false));
    client.setQueryData(['beds', 'summary'], { total: 1 });
    const before = spy.mock.calls.length;

    const discharge = renderHook(() => useDischarge('adm-1'), { wrapper });
    await act(async () => {
      await discharge.result.current.mutateAsync({ version: 1 } as never);
    });

    await vi.waitFor(() => expect(spy.mock.calls.length).toBeGreaterThan(before));
    expect(client.getQueryState(['beds', 'summary'])?.isInvalidated).toBe(true);
  });
});
