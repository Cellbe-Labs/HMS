import { ipKey, limiter } from '../../common/rate-limit.ts';
import { createRouter } from '../../common/router.ts';
import { PORTAL_COOKIE, portalController as c } from './portal.controller.ts';
import { portalExtrasController as x } from './portal-extras.controller.ts';
import { verifyPortalSession } from './portal.service.ts';

const r = createRouter();
const manage = { permission: 'portal.links.manage' } as const;

// Per device, on top of the per-link lock after 5 wrong tries: against guessing across links.
const verifyLimiter = limiter({
  windowMs: 15 * 60_000,
  limit: 20,
  message: 'Too many tries from this device. Wait 15 minutes and try again.',
});

// Asking to see a family member checks an MRN and date of birth: tight, per shared link (so a
// fresh portal session does not reset it) or per IP, against guessing other patients' details.
const familyRequestLimiter = limiter({
  windowMs: 60 * 60_000,
  limit: 10,
  message: 'Too many family requests. Wait an hour and try again, or ask the front desk.',
  key: (req) => {
    const linkId = verifyPortalSession(req.cookies?.[PORTAL_COOKIE] as string | undefined);
    return linkId ? `link:${linkId}` : ipKey(req);
  },
});

r.get('/portal/links', manage, c.listLinks);
r.post('/portal/links', manage, c.createLink);
r.post('/portal/links/:id/revoke', manage, c.revokeLink);

// The patient's side: no staff login; the link and the portal cookie are checked by the service.
r.post('/public/portal/verify', 'public', verifyLimiter, c.verify);
r.get('/public/portal/me', 'public', c.me);
r.post('/public/portal/logout', 'public', c.logout);

// Staff: approve family links, read patient feedback.
const approve = { permission: 'portal.links.approve' } as const;
r.get('/portal/family-links', approve, x.listFamilyLinks);
r.post('/portal/family-links/:id/approve', approve, x.approveFamilyLink);
r.post('/portal/family-links/:id/reject', approve, x.rejectFamilyLink);
r.post('/portal/family-links/:id/revoke', approve, x.revokeFamilyLink);
r.get('/portal/feedback', { permission: 'portal.feedback.read' }, x.listFeedback);

// The patient's side (portal cookie, checked by the service). Optional ?patientId= reads an
// approved family member's records.
r.get('/public/portal/departments', 'public', x.departments);
r.get('/public/portal/doctors', 'public', x.doctors);
r.get('/public/portal/slots', 'public', x.slots);
r.get('/public/portal/bookings', 'public', x.bookings);
r.post('/public/portal/bookings', 'public', x.book);
r.post('/public/portal/bookings/:id/cancel', 'public', x.cancelBooking);
r.get('/public/portal/lab-reports', 'public', x.labReports);
r.get('/public/portal/lab-reports/:id', 'public', x.labReport);
r.get('/public/portal/prescriptions', 'public', x.prescriptions);
r.get('/public/portal/discharge-summaries', 'public', x.dischargeSummaries);
r.post('/public/portal/feedback', 'public', x.sendFeedback);
r.get('/public/portal/family', 'public', x.family);
r.post('/public/portal/family', 'public', familyRequestLimiter, x.requestFamily);

export const portalRoutes = r.router;
