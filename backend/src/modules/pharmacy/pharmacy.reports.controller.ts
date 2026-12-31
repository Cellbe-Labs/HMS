import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { pharmacyReportParams, pharmacyReportQuery } from './pharmacy.reports.schemas.ts';
import { pharmacyReportsService } from './pharmacy.reports.service.ts';

export const pharmacyReportsController = {
  get: validate({ params: pharmacyReportParams, query: pharmacyReportQuery }, async (req, res) => {
    res.json(await pharmacyReportsService.pharmacyReport(authed(req.ctx), req.valid.params.report, req.valid.query));
  }),

  exportCsv: validate({ params: pharmacyReportParams, query: pharmacyReportQuery }, async (req, res) => {
    const file = await pharmacyReportsService.pharmacyReportCsv(authed(req.ctx), req.valid.params.report, req.valid.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.csv);
  }),
};
