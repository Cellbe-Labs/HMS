import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { idParams } from './pharmacy.schemas.ts';
import {
  barcodeParams,
  createPriceListBody,
  createSchemeBody,
  importMedicinesBody,
  listPriceListsQuery,
  listSchemesQuery,
  priceHistoryQuery,
  priceListItemBody,
  priceListItemParams,
  priceListItemsQuery,
  updatePriceListBody,
  updateSchemeBody,
} from './pharmacy.pricing.schemas.ts';
import { pricingService as s } from './pharmacy.pricing.service.ts';

export const pricingController = {
  priceHistory: validate({ params: idParams, query: priceHistoryQuery }, async (req, res) => {
    res.json(await s.listPriceHistory(authed(req.ctx), req.valid.params.id, req.valid.query));
  }),
  lookupBarcode: validate({ params: barcodeParams }, async (req, res) => {
    res.json({ data: await s.lookupBarcode(authed(req.ctx), req.valid.params.code) });
  }),
  batchLabel: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.batchLabel(authed(req.ctx), req.valid.params.id) });
  }),

  listPriceLists: validate({ query: listPriceListsQuery }, async (req, res) => {
    res.json(await s.listPriceLists(authed(req.ctx), req.valid.query));
  }),
  getPriceList: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await s.getPriceList(authed(req.ctx), req.valid.params.id) });
  }),
  createPriceList: validate({ body: createPriceListBody }, async (req, res) => {
    res.status(201).json({ data: await s.createPriceList(authed(req.ctx), req.valid.body) });
  }),
  updatePriceList: validate({ params: idParams, body: updatePriceListBody }, async (req, res) => {
    res.json({ data: await s.updatePriceList(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  deletePriceList: validate({ params: idParams }, async (req, res) => {
    await s.deletePriceList(authed(req.ctx), req.valid.params.id);
    res.status(204).end();
  }),
  listPriceListItems: validate({ params: idParams, query: priceListItemsQuery }, async (req, res) => {
    res.json(await s.listPriceListItems(authed(req.ctx), req.valid.params.id, req.valid.query));
  }),
  setPriceListItem: validate({ params: priceListItemParams, body: priceListItemBody }, async (req, res) => {
    res.json({ data: await s.setPriceListItem(authed(req.ctx), req.valid.params.id, req.valid.params.medicineId, req.valid.body) });
  }),
  removePriceListItem: validate({ params: priceListItemParams }, async (req, res) => {
    await s.removePriceListItem(authed(req.ctx), req.valid.params.id, req.valid.params.medicineId);
    res.status(204).end();
  }),

  listSchemes: validate({ query: listSchemesQuery }, async (req, res) => {
    res.json(await s.listSchemes(authed(req.ctx), req.valid.query));
  }),
  createScheme: validate({ body: createSchemeBody }, async (req, res) => {
    res.status(201).json({ data: await s.createScheme(authed(req.ctx), req.valid.body) });
  }),
  updateScheme: validate({ params: idParams, body: updateSchemeBody }, async (req, res) => {
    res.json({ data: await s.updateScheme(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  deleteScheme: validate({ params: idParams }, async (req, res) => {
    await s.deleteScheme(authed(req.ctx), req.valid.params.id);
    res.status(204).end();
  }),

  importTemplate: validate({}, async (_req, res) => {
    const file = s.importTemplate();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}.csv"`);
    res.send(file.csv);
  }),
  importMedicines: validate({ body: importMedicinesBody }, async (req, res) => {
    res.json({ data: await s.importMedicines(authed(req.ctx), req.valid.body) });
  }),
};
