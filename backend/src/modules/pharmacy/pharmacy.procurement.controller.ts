import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { idParams } from './pharmacy.schemas.ts';
import { reorderSuggestionsQuery } from './pharmacy.procurement.schemas.ts';
import {
  cancelPurchaseOrderBody,
  createPaymentBody,
  createPurchaseOrderBody,
  listPaymentsQuery,
  listPurchaseOrdersQuery,
  listSuppliersQuery,
  orderVersionBody,
  reversePurchaseBody,
  statementQuery,
  updatePurchaseBody,
  updatePurchaseOrderBody,
  updateSupplierBody,
} from './pharmacy.procurement.schemas.ts';
import { pharmacyService } from './pharmacy.service.ts';

export const procurementController = {
  listPurchaseOrders: validate({ query: listPurchaseOrdersQuery }, async (req, res) => {
    res.json(await pharmacyService.listPurchaseOrders(authed(req.ctx), req.valid.query));
  }),
  getPurchaseOrder: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await pharmacyService.getPurchaseOrder(authed(req.ctx), req.valid.params.id) });
  }),
  createPurchaseOrder: validate({ body: createPurchaseOrderBody }, async (req, res) => {
    res.status(201).json({ data: await pharmacyService.createPurchaseOrder(authed(req.ctx), req.valid.body) });
  }),
  updatePurchaseOrder: validate({ params: idParams, body: updatePurchaseOrderBody }, async (req, res) => {
    res.json({ data: await pharmacyService.updatePurchaseOrder(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  approvePurchaseOrder: validate({ params: idParams, body: orderVersionBody }, async (req, res) => {
    res.json({ data: await pharmacyService.approvePurchaseOrder(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  sendPurchaseOrder: validate({ params: idParams, body: orderVersionBody }, async (req, res) => {
    res.json({ data: await pharmacyService.sendPurchaseOrder(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  cancelPurchaseOrder: validate({ params: idParams, body: cancelPurchaseOrderBody }, async (req, res) => {
    res.json({ data: await pharmacyService.cancelPurchaseOrder(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  updatePurchase: validate({ params: idParams, body: updatePurchaseBody }, async (req, res) => {
    res.json({ data: await pharmacyService.updatePurchase(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  reversePurchase: validate({ params: idParams, body: reversePurchaseBody }, async (req, res) => {
    res.json({ data: await pharmacyService.reversePurchase(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  listSuppliers: validate({ query: listSuppliersQuery }, async (req, res) => {
    res.json(await pharmacyService.listPharmacySuppliers(authed(req.ctx), req.valid.query));
  }),
  getSupplier: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await pharmacyService.getPharmacySupplier(authed(req.ctx), req.valid.params.id) });
  }),
  updateSupplier: validate({ params: idParams, body: updateSupplierBody }, async (req, res) => {
    res.json({ data: await pharmacyService.updatePharmacySupplier(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  supplierStatement: validate({ params: idParams, query: statementQuery }, async (req, res) => {
    res.json({ data: await pharmacyService.supplierStatement(authed(req.ctx), req.valid.params.id, req.valid.query) });
  }),

  listPayables: validate({ query: listSuppliersQuery }, async (req, res) => {
    res.json(await pharmacyService.listPayables(authed(req.ctx), req.valid.query));
  }),
  listPayments: validate({ query: listPaymentsQuery }, async (req, res) => {
    res.json(await pharmacyService.listPayments(authed(req.ctx), req.valid.query));
  }),
  createPayment: validate({ body: createPaymentBody }, async (req, res) => {
    res.status(201).json({ data: await pharmacyService.createPayment(authed(req.ctx), req.valid.body) });
  }),

  reorderSuggestions: validate({ query: reorderSuggestionsQuery }, async (req, res) => {
    res.json(await pharmacyService.reorderSuggestions(authed(req.ctx), req.valid.query));
  }),
};
