import { authed } from '../../common/request-context.ts';
import { validate } from '../../common/validate.ts';
import {
  callNextBody,
  changeStatusBody,
  createAppointmentBody,
  doctorsQuery,
  idParams,
  assignDoctorBody,
  linkPatientBody,
  listAppointmentsQuery,
  opdDelayBody,
  opdSessionBody,
  queueBoardQuery,
  queueMoveBody,
  rescheduleBody,
  slotsQuery,
  summaryQuery,
  videoLinkBody,
} from './appointments.schemas.ts';
import { appointmentsService } from './appointments.service.ts';

export const appointmentsController = {
  doctors: validate({ query: doctorsQuery }, async (req, res) => {
    res.json({ data: await appointmentsService.doctors(authed(req.ctx), req.valid.query.date, req.valid.query.departmentId) });
  }),

  slots: validate({ query: slotsQuery }, async (req, res) => {
    res.json({ data: await appointmentsService.slots(authed(req.ctx), req.valid.query.doctorId, req.valid.query.date) });
  }),

  list: validate({ query: listAppointmentsQuery }, async (req, res) => {
    res.json(await appointmentsService.list(authed(req.ctx), req.valid.query));
  }),

  summary: validate({ query: summaryQuery }, async (req, res) => {
    res.json({ data: await appointmentsService.summary(authed(req.ctx), req.valid.query) });
  }),

  get: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await appointmentsService.get(authed(req.ctx), req.valid.params.id) });
  }),

  book: validate({ body: createAppointmentBody }, async (req, res) => {
    res.status(201).json({ data: await appointmentsService.book(authed(req.ctx), req.valid.body) });
  }),

  changeStatus: validate({ params: idParams, body: changeStatusBody }, async (req, res) => {
    res.json({ data: await appointmentsService.changeStatus(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  reschedule: validate({ params: idParams, body: rescheduleBody }, async (req, res) => {
    res.json({ data: await appointmentsService.reschedule(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  callNext: validate({ body: callNextBody }, async (req, res) => {
    res.json({ data: await appointmentsService.callNext(authed(req.ctx), req.valid.body.doctorId) });
  }),

  queueBoard: validate({ query: queueBoardQuery }, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ data: await appointmentsService.queueBoard(authed(req.ctx), req.valid.query) });
  }),

  assignDoctor: validate({ params: idParams, body: assignDoctorBody }, async (req, res) => {
    res.json({ data: await appointmentsService.assignDoctor(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
  linkPatient: validate({ params: idParams, body: linkPatientBody }, async (req, res) => {
    res.json({ data: await appointmentsService.linkPatient(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  moveInQueue: validate({ params: idParams, body: queueMoveBody }, async (req, res) => {
    res.json({ data: await appointmentsService.moveInQueue(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),

  remind: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await appointmentsService.remind(authed(req.ctx), req.valid.params.id) });
  }),

  myOpd: validate({}, async (req, res) => {
    res.json({ data: await appointmentsService.myOpd(authed(req.ctx)) });
  }),

  changeSession: validate({ body: opdSessionBody }, async (req, res) => {
    res.json({ data: await appointmentsService.changeSession(authed(req.ctx), req.valid.body) });
  }),

  setDelay: validate({ body: opdDelayBody }, async (req, res) => {
    res.json({ data: await appointmentsService.setDelay(authed(req.ctx), req.valid.body) });
  }),

  collectFee: validate({ params: idParams }, async (req, res) => {
    res.json({ data: await appointmentsService.collectFee(authed(req.ctx), req.valid.params.id) });
  }),

  setVideoLink: validate({ params: idParams, body: videoLinkBody }, async (req, res) => {
    res.json({ data: await appointmentsService.setVideoLink(authed(req.ctx), req.valid.params.id, req.valid.body) });
  }),
};
