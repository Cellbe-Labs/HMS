import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import { approveRefundRequestBody, createRefundRequestBody, idParams, payRefundRequestBody, rejectRefundRequestBody } from './billing.schemas.ts';
import { refundRequestsService } from './refund-requests.service.ts';

export const refundRequestsController = {
  approvals: validate({}, async (req, res) => {
    res.json({ data: await refundRequestsService.approvals(authed(req.ctx)) });
  }),
  create: validate({ body: createRefundRequestBody }, async (req, res) => {
    res.status(201).json({ data: await refundRequestsService.create(authed(req.ctx), req.valid.body) });
  }),
  approve: validate({ params: idParams, body: approveRefundRequestBody }, async (req, res) => {
    res.json({ data: await refundRequestsService.approve(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),
  reject: validate({ params: idParams, body: rejectRefundRequestBody }, async (req, res) => {
    res.json({ data: await refundRequestsService.reject(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  pay: validate({ params: idParams, body: payRefundRequestBody }, async (req, res) => {
    res.json({ data: await refundRequestsService.pay(authed(req.ctx), req.valid.params.id, req.valid.body.version) });
  }),
};
