import { z } from 'zod';
import { setFileHeaders } from '../../common/file-storage.ts';
import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import {
  closePendingBody,
  createExternalBody,
  createInteractionBody,
  listExternalQuery,
  listInteractionsQuery,
  listPendingQuery,
  medicineSafetyBody,
  safetyCheckBody,
  updateInteractionBody,
} from './pharmacy.safety.schemas.ts';
import { safetyService as s } from './pharmacy.safety.service.ts';

const idParams = z.object({ id: z.uuid() });

export const safetyController = {
  listInteractions: validate({ query: listInteractionsQuery }, async (req, res) => {
    res.json(await s.listInteractions(authed(req.ctx), req.valid.query));
  }),
  createInteraction: validate({ body: createInteractionBody }, async (req, res) => {
    res.status(201).json({ data: await s.createInteraction(authed(req.ctx), req.valid.body) });
  }),
  updateInteraction: validate({ params: idParams, body: updateInteractionBody }, async (req, res) => {
    res.json({ data: await s.updateInteraction(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  getMedicineSafety: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.getMedicineSafety(authed(req.ctx), req.valid.params.id) });
  }),
  saveMedicineSafety: validate({ params: idParams, body: medicineSafetyBody }, async (req, res) => {
    res.json({ data: await s.saveMedicineSafety(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  check: validate({ body: safetyCheckBody }, async (req, res) => {
    res.json({ data: await s.check(authed(req.ctx), req.valid.body) });
  }),
  counselling: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.counsellingOfSale(authed(req.ctx), req.valid.params.id) });
  }),

  listExternal: validate({ query: listExternalQuery }, async (req, res) => {
    res.json(await s.listExternal(authed(req.ctx), req.valid.query));
  }),
  getExternal: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.getExternal(authed(req.ctx), req.valid.params.id) });
  }),
  createExternal: validate({ body: createExternalBody }, async (req, res) => {
    res.status(201).json({ data: await s.createExternal(authed(req.ctx), req.valid.body) });
  }),
  // multipart/form-data with the file in "file" (parsed by multer in the route).
  uploadExternalDocument: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.uploadExternalDocument(authed(req.ctx), req.valid.params.id, req.file) });
  }),
  openExternalDocument: validate({ params: idParams }, async (req, res) => {
    const file = await s.openExternalDocument(authed(req.ctx), req.valid.params.id);
    setFileHeaders(res, file);
    file.stream.pipe(res);
  }),

  listPending: validate({ query: listPendingQuery }, async (req, res) => {
    res.json(await s.listPending(authed(req.ctx), req.valid.query));
  }),
  closePending: validate({ params: idParams, body: closePendingBody }, async (req, res) => {
    res.json({ data: await s.closePending(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  worklistSummary: validate({}, async (req, res) => {
    res.json({ data: await s.worklistSummary(authed(req.ctx)) });
  }),
};
