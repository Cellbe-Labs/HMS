import { z } from 'zod';
import { paginationQuery, sortQuery } from '../common/pagination.ts';

export const AUDIT_ACTIONS = [
  'read',
  'create',
  'update',
  'delete',
  'deactivate',
  'reactivate',
  'login',
  'login_failed',
  'logout',
  'password_change',
  'password_reset',
  'permissions_change',
  'export',
  // Security events: a refused permission, or an attempt to grant or take over more access.
  'access_denied',
  'privilege_escalation_attempt',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

const filters = {
  search: paginationQuery.shape.search,
  userId: z.uuid().optional(),
  action: z.enum(AUDIT_ACTIONS).optional(),
  entity: z.string().max(64).optional(),
  entityId: z.string().max(64).optional(),
  patientId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};

export const auditLogQuery = paginationQuery.extend({ ...filters, sort: sortQuery(['occurredAt']) });
export const auditExportQuery = z.object(filters);

export type AuditLogQuery = z.infer<typeof auditLogQuery>;
export type AuditExportQuery = z.infer<typeof auditExportQuery>;
