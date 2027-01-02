import { prisma, type Db, type Prisma } from '../database/client.ts';
import { toPage } from '../common/pagination.ts';
import type { AuthedContext, RequestContext } from '../common/request-context.ts';
import { auditRepository } from './audit.repository.ts';
import { csvRow } from './audit.csv.ts';
import { describeDevice } from './device.ts';
import type { AuditAction, AuditExportQuery, AuditLogQuery } from './audit.schemas.ts';

export const AUDIT_EXPORT_MAX_ROWS = 10_000;
const EXPORT_BATCH = 1000;
const EXPORT_HEADER = ['When (UTC)', 'Who', 'Action', 'Entity', 'Entity id', 'Patient id', 'Summary', 'IP', 'Device'];

export interface AuditEntry {
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  patientId?: string | null;
  summary?: string;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  // For events before login (failed login), when ctx has no user yet.
  actor?: { id: string | null; name: string | null; hospitalId: string | null; branchId: string | null };
}

type Comparable = Record<string, unknown>;

function normalize(value: unknown) {
  return value instanceof Date ? value.toISOString() : value;
}

// Field-by-field changes between two versions of a record, limited to the given fields.
export function diffChanges<T extends Comparable>(before: T, after: T, fields: readonly (keyof T & string)[]) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const from = normalize(before[field]);
    const to = normalize(after[field]);
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from: from ?? null, to: to ?? null };
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

function toRow(ctx: RequestContext, entry: AuditEntry) {
  const actor = entry.actor ?? {
    id: ctx.user?.id ?? null,
    name: ctx.user?.name ?? null,
    hospitalId: ctx.user?.hospitalId ?? null,
    branchId: ctx.user?.branchId ?? null,
  };
  return {
    hospitalId: actor.hospitalId,
    branchId: actor.branchId,
    userId: actor.id,
    userName: actor.name,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    patientId: entry.patientId ?? null,
    summary: entry.summary ?? null,
    changes: (entry.changes ?? undefined) as Prisma.InputJsonValue | undefined,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
  };
}

export const auditService = {
  // Pass the transaction client when the change itself runs in a transaction, so the
  // change and its audit row are saved together or not at all.
  async record(ctx: RequestContext, entry: AuditEntry, db: Db = prisma) {
    await auditRepository.create(toRow(ctx, entry), db);
  },

  // Many rows in one insert, for a list or export that reads many patients at once.
  async recordMany(ctx: RequestContext, entries: AuditEntry[], db: Db = prisma) {
    if (entries.length === 0) return;
    await auditRepository.createMany(entries.map((entry) => toRow(ctx, entry)), db);
  },

  // The newest entries about one record, for a "History" panel.
  async forEntity(ctx: AuthedContext, entity: string, entityId: string, pageSize: number) {
    return auditRepository.list(ctx.user.hospitalId, { entity, entityId, page: 1, pageSize } as AuditLogQuery);
  },

  async list(ctx: AuthedContext, query: AuditLogQuery) {
    const { rows, total } = await auditRepository.list(ctx.user.hospitalId, query);
    return toPage(rows.map((r) => ({ ...r, device: describeDevice(r.userAgent) })), total, query);
  },

  // The filtered log as CSV, newest first, at most AUDIT_EXPORT_MAX_ROWS rows, written in batches
  // to `write`. The export itself is recorded in the audit log.
  async exportCsv(ctx: AuthedContext, query: AuditExportQuery, write: (chunk: string) => unknown) {
    await write(`\uFEFF${csvRow(EXPORT_HEADER)}`);
    let sent = 0;
    let cursor: string | undefined;
    while (sent < AUDIT_EXPORT_MAX_ROWS) {
      const rows = await auditRepository.exportBatch(ctx.user.hospitalId, query, Math.min(EXPORT_BATCH, AUDIT_EXPORT_MAX_ROWS - sent), cursor);
      if (rows.length === 0) break;
      await write(
        rows
          .map((r) => csvRow([r.occurredAt.toISOString(), r.userName, r.action, r.entity, r.entityId, r.patientId, r.summary, r.ip, describeDevice(r.userAgent)]))
          .join(''),
      );
      sent += rows.length;
      cursor = rows[rows.length - 1]!.id;
      if (rows.length < EXPORT_BATCH) break;
    }
    await this.record(ctx, { action: 'export', entity: 'audit_log', summary: `Exported ${sent} audit log rows${sent >= AUDIT_EXPORT_MAX_ROWS ? ' (capped)' : ''}` });
    return sent;
  },
};
