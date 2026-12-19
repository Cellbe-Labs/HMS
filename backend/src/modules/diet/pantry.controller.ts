import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import {
  admissionParams,
  cancelPantryOrderBody,
  createPantryItemBody,
  createPantryOrderBody,
  idParams,
  listPantryItemsQuery,
  listPantryOrdersQuery,
  pantryAdmittedQuery,
  pantryVersionBody,
  updatePantryItemBody,
} from './diet.schemas.ts';
import { pantryService as s } from './pantry.service.ts';

export const pantryController = {
  listItems: validate({ query: listPantryItemsQuery }, async (req, res) => {
    res.json(await s.listItems(authed(req.ctx), req.valid.query));
  }),

  createItem: validate({ body: createPantryItemBody }, async (req, res) => {
    res.status(201).json({ data: await s.createItem(authed(req.ctx), req.valid.body) });
  }),

  updateItem: validate({ params: idParams, body: updatePantryItemBody }, async (req, res) => {
    res.json({ data: await s.updateItem(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  admitted: validate({ query: pantryAdmittedQuery }, async (req, res) => {
    res.json(await s.admitted(authed(req.ctx), req.valid.query));
  }),

  orderContext: validate({ params: admissionParams }, async (req, res) => {
    res.json({ data: await s.orderContext(authed(req.ctx), req.valid.params.admissionId) });
  }),

  placeOrder: validate({ params: admissionParams, body: createPantryOrderBody }, async (req, res) => {
    res.status(201).json({ data: await s.placeOrder(authed(req.ctx), req.valid.params.admissionId, req.valid.body) });
  }),

  listOrders: validate({ query: listPantryOrdersQuery }, async (req, res) => {
    res.json(await s.listOrders(authed(req.ctx), req.valid.query));
  }),

  startPreparing: validate({ params: idParams, body: pantryVersionBody }, async (req, res) => {
    res.json({ data: await s.startPreparing(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  deliver: validate({ params: idParams, body: pantryVersionBody }, async (req, res) => {
    res.json({ data: await s.deliver(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  cancel: validate({ params: idParams, body: cancelPantryOrderBody }, async (req, res) => {
    res.json({ data: await s.cancel(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
};
