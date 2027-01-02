import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import {
  cancelBillBody,
  collectionsQuery,
  feesPendingQuery,
  createBillBody,
  createPaymentBody,
  finaliseBillBody,
  idParams,
  listBillsQuery,
  toCollectQuery,
  listPaymentsQuery,
  patientParams,
  patientServicesQuery,
  shiftCashQuery,
  createShiftHandoverBody,
  listShiftHandoversQuery,
  updateBillBody,
} from './billing.schemas.ts';
import { billingService } from './billing.service.ts';

export const billingController = {
  listBills: validate({ query: listBillsQuery }, async (req, res) => {
    res.json(await billingService.listBills(authed(req.ctx), req.valid.query));
  }),

  toCollect: validate({ query: toCollectQuery }, async (req, res) => {
    res.json(await billingService.toCollect(authed(req.ctx), req.valid.query));
  }),

  getBill: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await billingService.getBill(authed(req.ctx), req.valid.params.id) });
  }),

  createBill: validate({ body: createBillBody }, async (req, res) => {
    res.status(201).json({ data: await billingService.createBill(authed(req.ctx), req.valid.body) });
  }),

  updateBill: validate({ params: idParams, body: updateBillBody }, async (req, res) => {
    res.json({ data: await billingService.updateBill(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  finaliseBill: validate({ params: idParams, body: finaliseBillBody }, async (req, res) => {
    res.json({ data: await billingService.finaliseBill(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  cancelBill: validate({ params: idParams, body: cancelBillBody }, async (req, res) => {
    res.json({ data: await billingService.cancelBill(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  listPayments: validate({ query: listPaymentsQuery }, async (req, res) => {
    res.json(await billingService.listPayments(authed(req.ctx), req.valid.query));
  }),

  getPayment: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await billingService.getPayment(authed(req.ctx), req.valid.params.id) });
  }),

  createPayment: validate({ body: createPaymentBody }, async (req, res) => {
    res.status(201).json({ data: await billingService.recordPayment(authed(req.ctx), req.valid.body) });
  }),

  patientAccount: validate({ params: patientParams }, async (req, res) => {
    res.json({ data: await billingService.patientAccount(authed(req.ctx), req.valid.params.patientId) });
  }),

  patientServices: validate({ params: patientParams, query: patientServicesQuery }, async (req, res) => {
    res.json(await billingService.patientServices(authed(req.ctx), req.valid.params.patientId, req.valid.query));
  }),

  feesPending: validate({ query: feesPendingQuery }, async (req, res) => {
    res.json({ data: await billingService.feesPending(authed(req.ctx), req.valid.query.date) });
  }),

  collections: validate({ query: collectionsQuery }, async (req, res) => {
    res.json({ data: await billingService.collections(authed(req.ctx), req.valid.query.date) });
  }),

  shiftCash: validate({ query: shiftCashQuery }, async (req, res) => {
    const { from, to, userId } = req.valid.query;
    res.json({ data: await billingService.shiftCash(authed(req.ctx), { from, to, userId }) });
  }),

  createShiftHandover: validate({ body: createShiftHandoverBody }, async (req, res) => {
    res.status(201).json({ data: await billingService.createShiftHandover(authed(req.ctx), req.valid.body) });
  }),

  listShiftHandovers: validate({ query: listShiftHandoversQuery }, async (req, res) => {
    res.json(await billingService.listShiftHandovers(authed(req.ctx), req.valid.query));
  }),
};
