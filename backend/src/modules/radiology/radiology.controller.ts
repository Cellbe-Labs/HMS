import { authed } from '../../common/request-context.ts';
import { setFileHeaders } from '../../common/file-storage.ts';
import { validate } from '../../common/validate.ts';
import { addendumBody, cancelBody, createOrderBody, fileParams, idParams, openFileQuery, listOrdersQuery, performBody, reportBody, scheduleBody, versionBody } from './radiology.schemas.ts';
import { radiologyFilesService } from './radiology-files.service.ts';
import { radiologyService } from './radiology.service.ts';

export const radiologyController = {
  listFiles: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await radiologyFilesService.listFiles(authed(req.ctx), req.valid.params.id) });
  }),

  // multipart/form-data: file "file" (parsed by multer in the route).
  uploadFile: validate({ params: idParams }, async (req, res) => {
    res.status(201).json({ data: await radiologyFilesService.uploadFile(authed(req.ctx), req.valid.params.id, req.file) });
  }),

  openFile: validate({ params: fileParams, query: openFileQuery }, async (req, res) => {
    const file = await radiologyFilesService.openFile(authed(req.ctx), req.valid.params.id, req.valid.params.fileId);
    setFileHeaders(res, file, { download: req.valid.query.download === 'true' });
    file.stream.pipe(res);
  }),

  listOrders: validate({ query: listOrdersQuery }, async (req, res) => {
    res.json(await radiologyService.listOrders(authed(req.ctx), req.valid.query));
  }),

  getOrder: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await radiologyService.getOrder(authed(req.ctx), req.valid.params.id) });
  }),

  createOrder: validate({ body: createOrderBody }, async (req, res) => {
    res.status(201).json({ data: await radiologyService.createOrder(authed(req.ctx), req.valid.body) });
  }),

  schedule: validate({ params: idParams, body: scheduleBody }, async (req, res) => {
    res.json({ data: await radiologyService.schedule(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  perform: validate({ params: idParams, body: performBody }, async (req, res) => {
    res.json({ data: await radiologyService.perform(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  cancel: validate({ params: idParams, body: cancelBody }, async (req, res) => {
    res.json({ data: await radiologyService.cancel(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  saveReport: validate({ params: idParams, body: reportBody }, async (req, res) => {
    res.json({ data: await radiologyService.saveReport(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  verify: validate({ params: idParams, body: versionBody }, async (req, res) => {
    res.json({ data: await radiologyService.verify(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),

  addAddendum: validate({ params: idParams, body: addendumBody }, async (req, res) => {
    res.status(201).json({ data: await radiologyService.addAddendum(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
};
