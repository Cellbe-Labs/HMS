import { createRouter } from '../common/router.ts';
import { auditController } from './audit.controller.ts';

const r = createRouter();

r.get('/audit-logs/export', { permission: 'audit.read' }, auditController.export);
r.get('/audit-logs', { permission: 'audit.read' }, auditController.list);

export const auditRoutes = r.router;
