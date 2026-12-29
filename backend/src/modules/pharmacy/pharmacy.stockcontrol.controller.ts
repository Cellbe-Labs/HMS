import { z } from 'zod';
import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { stockControlService as s } from './pharmacy.stockcontrol.service.ts';
import {
  createCountBody,
  createRecallBody,
  createStoreBody,
  createTransferBody,
  enterCountsBody,
  holdBatchBody,
  listCountsQuery,
  listRecallsQuery,
  listTransfersQuery,
  markdownBody,
  nearExpiryQuery,
  nearExpiryRulesBody,
  releaseBatchBody,
  updateStoreBody,
  versionBody,
  writeOffBody,
} from './pharmacy.stockcontrol.schemas.ts';

const idParams = z.object({ id: z.uuid() });

export const stockControlController = {
  holdBatch: validate({ params: idParams, body: holdBatchBody }, async (req, res) => {
    res.json({ data: await s.holdBatch(authed(req.ctx), req.valid.params.id, req.valid.body.reason) });
  }),
  releaseBatch: validate({ params: idParams, body: releaseBatchBody }, async (req, res) => {
    res.json({ data: await s.releaseBatch(authed(req.ctx), req.valid.params.id, req.valid.body.note) });
  }),
  listRecalls: validate({ query: listRecallsQuery }, async (req, res) => {
    res.json(await s.listRecalls(authed(req.ctx), req.valid.query));
  }),
  createRecall: validate({ body: createRecallBody }, async (req, res) => {
    res.status(201).json({ data: await s.createRecall(authed(req.ctx), req.valid.body) });
  }),
  getRecall: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.recallDetail(authed(req.ctx), req.valid.params.id) });
  }),
  recallPatients: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.recallPatients(authed(req.ctx), req.valid.params.id) });
  }),

  listStores: validate({}, async (req, res) => {
    res.json({ data: await s.listStores(authed(req.ctx)) });
  }),
  createStore: validate({ body: createStoreBody }, async (req, res) => {
    res.status(201).json({ data: await s.createStore(authed(req.ctx), req.valid.body) });
  }),
  updateStore: validate({ params: idParams, body: updateStoreBody }, async (req, res) => {
    res.json({ data: await s.updateStore(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  listCounts: validate({ query: listCountsQuery }, async (req, res) => {
    res.json(await s.listCounts(authed(req.ctx), req.valid.query));
  }),
  createCount: validate({ body: createCountBody }, async (req, res) => {
    res.status(201).json({ data: await s.createCount(authed(req.ctx), req.valid.body) });
  }),
  getCount: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.getCount(authed(req.ctx), req.valid.params.id) });
  }),
  enterCounts: validate({ params: idParams, body: enterCountsBody }, async (req, res) => {
    res.json({ data: await s.enterCounts(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  submitCount: validate({ params: idParams, body: versionBody }, async (req, res) => {
    res.json({ data: await s.submitCount(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),
  approveCount: validate({ params: idParams, body: versionBody }, async (req, res) => {
    res.json({ data: await s.approveCount(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),

  listTransfers: validate({ query: listTransfersQuery }, async (req, res) => {
    res.json(await s.listTransfers(authed(req.ctx), req.valid.query));
  }),
  createTransfer: validate({ body: createTransferBody }, async (req, res) => {
    res.status(201).json({ data: await s.createTransfer(authed(req.ctx), req.valid.body) });
  }),
  getTransfer: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.getTransfer(authed(req.ctx), req.valid.params.id) });
  }),
  issueTransfer: validate({ params: idParams, body: versionBody }, async (req, res) => {
    res.json({ data: await s.issueTransfer(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),
  receiveTransfer: validate({ params: idParams, body: versionBody }, async (req, res) => {
    res.json({ data: await s.receiveTransfer(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),
  cancelTransfer: validate({ params: idParams, body: versionBody }, async (req, res) => {
    res.json({ data: await s.cancelTransfer(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),

  nearExpiry: validate({ query: nearExpiryQuery }, async (req, res) => {
    res.json(await s.nearExpiry(authed(req.ctx), req.valid.query));
  }),
  getNearExpiryRules: validate({}, async (req, res) => {
    res.json({ data: await s.nearExpiryRules(authed(req.ctx)) });
  }),
  saveNearExpiryRules: validate({ body: nearExpiryRulesBody }, async (req, res) => {
    res.json({ data: await s.saveNearExpiryRules(authed(req.ctx), req.valid.body) });
  }),
  setMarkdown: validate({ params: idParams, body: markdownBody }, async (req, res) => {
    res.json({ data: await s.setMarkdown(authed(req.ctx), req.valid.params.id, req.valid.body.percent) });
  }),
  writeOffExpired: validate({ body: writeOffBody }, async (req, res) => {
    res.json({ data: await s.writeOffExpired(authed(req.ctx), req.valid.body) });
  }),
};
