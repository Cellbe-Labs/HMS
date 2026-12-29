import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { emergencyApi } from '../api/emergency-api';
import { emergencyKeys, useUpdateStatus } from './use-emergency';

describe('emergency summary refreshes after a case changes', () => {
  it('invalidates the board summary when a status change succeeds', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    vi.spyOn(emergencyApi, 'updateStatus').mockResolvedValue({ id: 'c1' } as never);
    client.setQueryData(emergencyKeys.summary, { open: 3 });

    const hook = renderHook(() => useUpdateStatus('c1'), { wrapper });
    await act(async () => {
      await hook.result.current.mutateAsync({ status: 'IN_TREATMENT' } as never);
    });

    expect(client.getQueryState(emergencyKeys.summary)?.isInvalidated).toBe(true);
  });
});
