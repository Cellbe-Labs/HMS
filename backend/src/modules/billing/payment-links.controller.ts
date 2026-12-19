import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { cancelPaymentLinkBody, createPaymentLinkBody, idParams, markPaymentLinkPaidBody } from './billing.schemas.ts';
import { paymentLinksService } from './payment-links.service.ts';

export const paymentLinksController = {
  listForBill: validate({ params: idParams }, async (req, res) => {
    res.json(await paymentLinksService.listForBill(authed(req.ctx), req.valid.params.id));
  }),
  createLink: validate({ params: idParams, body: createPaymentLinkBody }, async (req, res) => {
    res.status(201).json({ data: await paymentLinksService.createLink(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  cancelLink: validate({ params: idParams, body: cancelPaymentLinkBody }, async (req, res) => {
    res.json({ data: await paymentLinksService.cancelLink(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  markPaid: validate({ params: idParams, body: markPaymentLinkPaidBody }, async (req, res) => {
    res.json({ data: await paymentLinksService.markPaid(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
};
