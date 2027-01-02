import { describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../test/context.ts';
import { mockDbModule } from '../test/mock-db.ts';

vi.mock('../database/client.ts', () => mockDbModule());
vi.mock('./audit.repository.ts', () => ({ auditRepository: { create: vi.fn(), createMany: vi.fn(), list: vi.fn(), exportBatch: vi.fn() } }));

const { auditService, diffChanges } = await import('./audit.service.ts');
const { auditRepository } = await import('./audit.repository.ts');

describe('diffChanges', () => {
  it('lists only the fields that changed', () => {
    const before = { name: 'OPD', isActive: true, updatedAt: new Date('2026-01-01') };
    const after = { name: 'OPD', isActive: false, updatedAt: new Date('2026-02-01') };
    expect(diffChanges(before, after, ['name', 'isActive'])).toEqual({ isActive: { from: true, to: false } });
  });

  it('returns null when nothing changed', () => {
    expect(diffChanges({ a: 1 }, { a: 1 }, ['a'])).toBeNull();
  });
});

describe('auditService.record', () => {
  it('stamps the acting user and request', async () => {
    const ctx = makeCtx();
    await auditService.record(ctx, { action: 'update', entity: 'tax', entityId: 't1' });

    expect(vi.mocked(auditRepository.create).mock.calls[0]![0]).toMatchObject({
      userId: ctx.user.id,
      userName: ctx.user.name,
      hospitalId: ctx.user.hospitalId,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  });
});

describe('auditService.recordMany', () => {
  it('writes every row in one insert, and nothing for none', async () => {
    const ctx = makeCtx();
    await auditService.recordMany(ctx, [{ action: 'read', entity: 'report', patientId: 'p1' }, { action: 'read', entity: 'report', patientId: 'p2' }]);
    await auditService.recordMany(ctx, []);
    expect(auditRepository.createMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(auditRepository.createMany).mock.calls[0]![0].map((r) => [r.patientId, r.userId])).toEqual([['p1', ctx.user.id], ['p2', ctx.user.id]]);
  });
});

describe('auditService.exportCsv', () => {
  it('writes a header and rows, then audits the export', async () => {
    vi.mocked(auditRepository.exportBatch).mockResolvedValueOnce([
      { id: 'a1', occurredAt: new Date('2026-01-01T00:00:00Z'), userName: 'Asha', action: 'update', entity: 'user', entityId: 'u1', patientId: null, summary: '=bad', ip: '1.1.1.1', userAgent: null },
    ] as never);
    const chunks: string[] = [];
    const ctx = makeCtx();
    const sent = await auditService.exportCsv(ctx, { search: undefined }, (c) => void chunks.push(c));
    expect(sent).toBe(1);
    expect(chunks.join('')).toContain("'=bad");
    expect(vi.mocked(auditRepository.create).mock.calls.at(-1)![0]).toMatchObject({ action: 'export', entity: 'audit_log' });
  });
});
