import { authed } from '../common/request-context.ts';
import { validate } from '../common/validate.ts';
import { auditExportQuery, auditLogQuery } from './audit.schemas.ts';
import { auditService } from './audit.service.ts';

export const auditController = {
  list: validate({ query: auditLogQuery }, async (req, res) => {
    res.json(await auditService.list(authed(req.ctx), req.valid.query));
  }),

  export: validate({ query: auditExportQuery }, async (req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    await auditService.exportCsv(authed(req.ctx), req.valid.query, (chunk) => {
      res.write(chunk);
    });
    res.end();
  }),
};
