import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { consultNoteDraftBody, dischargeSummaryDraftBody, labExplanationDraftBody, labResultsDraftBody, listRequestsQuery, usageQuery } from './ai.schemas.ts';
import { aiService as s } from './ai.service.ts';

export const aiController = {
  status: validate({}, async (_req, res) => {
    res.json({ data: s.status() });
  }),

  dischargeSummary: validate({ body: dischargeSummaryDraftBody }, async (req, res) => {
    res.json({ data: await s.dischargeSummaryDraft(authed(req.ctx), req.valid.body.admissionId) });
  }),

  consultNote: validate({ body: consultNoteDraftBody }, async (req, res) => {
    res.json({ data: await s.consultNoteDraft(authed(req.ctx), req.valid.body) });
  }),

  labExplanation: validate({ body: labExplanationDraftBody }, async (req, res) => {
    res.json({ data: await s.labExplanationDraft(authed(req.ctx), req.valid.body) });
  }),

  // multipart/form-data: the report is the "file" part (parsed by multer in the route).
  labResults: validate({ body: labResultsDraftBody }, async (req, res) => {
    res.json({ data: await s.labResultsFromReport(authed(req.ctx), req.valid.body, req.file) });
  }),

  listRequests: validate({ query: listRequestsQuery }, async (req, res) => {
    res.json(await s.listRequests(authed(req.ctx), req.valid.query));
  }),

  usage: validate({ query: usageQuery }, async (req, res) => {
    res.json({ data: await s.usage(authed(req.ctx), req.valid.query) });
  }),
};
