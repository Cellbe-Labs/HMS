import { createRouter } from '../../common/router.ts';
import { appointmentsController as c } from './appointments.controller.ts';

const r = createRouter();
const read = { permission: 'appointments.read' } as const;

r.get('/appointments/doctors', read, c.doctors);
r.get('/appointments/slots', read, c.slots);
// The waiting-room TV: its own permission, so a display login can open nothing else.
r.get('/appointments/queue-board', { anyPermission: ['appointments.queue.display', 'appointments.read'] }, c.queueBoard);
r.post('/appointments/call-next', { permission: 'appointments.consult' }, c.callNext);
// The doctor's OPD today (decision 0025): the doctor runs their own, the desk anyone's (the service checks which).
const runSession = { anyPermission: ['appointments.session.run', 'appointments.session.manage'] } as const;
r.get('/appointments/my-opd', { permission: 'appointments.session.run' }, c.myOpd);
r.post('/appointments/opd-session', runSession, c.changeSession);
r.put('/appointments/opd-session/delay', runSession, c.setDelay);
r.get('/appointments/summary', read, c.summary);
r.get('/appointments', read, c.list);
r.post('/appointments', { permission: 'appointments.book' }, c.book);
r.get('/appointments/:id', read, c.get);
// Front desk checks in, cancels, marks no-shows; the doctor calls in and completes (the service
// checks which permission each change needs).
r.post('/appointments/:id/status', { anyPermission: ['appointments.book', 'appointments.consult'] }, c.changeStatus);
r.post('/appointments/:id/reschedule', { permission: 'appointments.book' }, c.reschedule);
// A phone booking: the patient has arrived and been registered.
r.post('/appointments/:id/assign-doctor', { permission: 'appointments.book' }, c.assignDoctor);
r.post('/appointments/:id/link-patient', { permission: 'appointments.book' }, c.linkPatient);
// The desk decides who goes next.
r.post('/appointments/:id/queue-move', { permission: 'appointments.book' }, c.moveInQueue);
// The consultation bill at the quoted fee, for the desk to finalise and take payment on.
r.post('/appointments/:id/collect-fee', { permission: 'billing.bills.create' }, c.collectFee);
r.post('/appointments/:id/remind', { permission: 'appointments.book' }, c.remind);
r.put('/appointments/:id/video-link', { anyPermission: ['appointments.book', 'appointments.consult'] }, c.setVideoLink);

export const appointmentsRoutes = r.router;
