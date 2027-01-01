import { describe, expect, it, vi } from 'vitest';

const findMany = vi.fn(async (_args: unknown) => []);
const count = vi.fn(async (_args: unknown) => 0);
vi.mock('../../database/client.ts', () => ({
  prisma: {
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    billingBill: { findMany, count, fields: { totalMinor: 'totalMinor' } },
  },
  Prisma: {},
}));

const { billingRepository } = await import('./billing.repository.ts');
const none = { start: undefined, end: undefined } as never;
const where = () => (findMany.mock.calls.at(-1)![0] as { where: { OR?: unknown[] } }).where;

describe('billingRepository.listBills search', () => {
  it('matches the bill number OR the patients found by name or MRN', async () => {
    await billingRepository.listBills('b', { page: 1, pageSize: 20, search: 'Rao' } as never, none, ['p1', 'p2']);
    expect(where().OR).toEqual([{ billNumber: { contains: 'Rao', mode: 'insensitive' } }, { patientId: { in: ['p1', 'p2'] } }]);
  });

  it('still finds a bill number when no patient matches', async () => {
    await billingRepository.listBills('b', { page: 1, pageSize: 20, search: 'BILL-26' } as never, none, []);
    expect(where().OR).toEqual([{ billNumber: { contains: 'BILL-26', mode: 'insensitive' } }]);
  });

  it('adds no search filter without a term', async () => {
    await billingRepository.listBills('b', { page: 1, pageSize: 20 } as never, none);
    expect(where().OR).toBeUndefined();
  });
});
