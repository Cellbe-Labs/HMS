import { z } from 'zod';
import { booleanQuery } from '../../common/pagination.ts';

// Kinds that stay on top until the recipient acknowledges them.
export const CRITICAL_KINDS = ['LAB_CRITICAL', 'RADIOLOGY_CRITICAL'] as const;

export const idParams = z.object({ id: z.uuid() });

export const listNotificationsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  unread: booleanQuery,
  // Only critical alerts not yet acknowledged.
  critical: booleanQuery,
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuery>;

export const OUTBOUND_STATUSES = ['QUEUED', 'SENT', 'FAILED', 'NOT_SENT_DISABLED'] as const;

export const listOutboundQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(OUTBOUND_STATUSES).optional(),
  patientId: z.uuid().optional(),
});

export type ListOutboundQuery = z.infer<typeof listOutboundQuery>;
