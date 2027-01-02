import { readFileSync } from 'node:fs';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type RequestHandler, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { parse as parseYaml } from 'yaml';
import { auditRoutes } from './audit/audit.routes.ts';
import { errorHandler, notFoundHandler } from './common/error-handler.ts';
import { AppError } from './common/errors.ts';
import { limiter } from './common/rate-limit.ts';
import { logger, requestErrorObject, requestLogSerializers } from './common/logger.ts';
import { registerPatientsMergedHandlers } from './common/patients-merged-handlers.ts';
import { registerPatientDeceasedHandlers } from './common/patient-deceased-handlers.ts';
import { registerEmergencyPatientAdmitted } from './modules/emergency/events/patient-admitted.ts';
import { requestContext } from './common/request-context.ts';
import { env } from './config/env.ts';
import { prisma } from './database/client.ts';
import { authenticate } from './modules/auth/index.ts';
import { authRoutes } from './modules/auth/auth.routes.ts';
import { patientsRoutes } from './modules/patients/patients.routes.ts';
import { inventoryRoutes } from './modules/inventory/inventory.routes.ts';
import { billingRoutes } from './modules/billing/billing.routes.ts';
import { appointmentsRoutes } from './modules/appointments/appointments.routes.ts';
import { portalRoutes } from './modules/portal/portal.routes.ts';
import { frontdeskRoutes } from './modules/frontdesk/frontdesk.routes.ts';
import { opdRoutes } from './modules/opd/opd.routes.ts';
import { registerBillCancelledHandler } from './modules/opd/index.ts';
import { labRoutes, registerOpdVisitCompletedHandler } from './modules/lab/index.ts';
import { pharmacyRoutes, registerPharmacyOpdVisitCompleted } from './modules/pharmacy/index.ts';
import { bedsRoutes } from './modules/beds/beds.routes.ts';
import { ipdRoutes } from './modules/ipd/index.ts';
import { emergencyRoutes } from './modules/emergency/index.ts';
import { reportsRoutes } from './modules/reports/index.ts';
import { notificationsRoutes } from './modules/notifications/notifications.routes.ts';
import { registerNotificationHandlers } from './modules/notifications/index.ts';
import { staffRoutes } from './modules/staff/staff.routes.ts';
import { settingsRoutes } from './modules/settings/settings.routes.ts';
import { icuRoutes } from './modules/icu/icu.routes.ts';
import { otRoutes } from './modules/ot/ot.routes.ts';
import { nursingRoutes } from './modules/nursing/nursing.routes.ts';
import { cssdRoutes } from './modules/cssd/cssd.routes.ts';
import { radiologyRoutes } from './modules/radiology/radiology.routes.ts';
import { registerRadiologyOpdVisitCompleted } from './modules/radiology/index.ts';
import { bloodbankRoutes } from './modules/bloodbank/bloodbank.routes.ts';
import { emrRoutes } from './modules/emr/emr.routes.ts';
import { misRoutes } from './modules/mis/mis.routes.ts';
import { aiRoutes } from './modules/ai/ai.routes.ts';
import { specialtyRoutes } from './modules/specialty/specialty.routes.ts';
import { accountsRoutes } from './modules/accounts/accounts.routes.ts';
import { registerAccountsPharmacyCredit, registerAccountsSupplierPayments } from './modules/accounts/index.ts';
import { insuranceRoutes } from './modules/insurance/insurance.routes.ts';
import { dietRoutes } from './modules/diet/diet.routes.ts';
import { housekeepingRoutes } from './modules/housekeeping/housekeeping.routes.ts';
import { registerHousekeepingBedReleased } from './modules/housekeeping/index.ts';
import { registerBillingClaimSettled } from './modules/billing/index.ts';
import { registerInsuranceBillCancelled } from './modules/insurance/index.ts';
import { assetsRoutes } from './modules/assets/assets.routes.ts';
import { ambulanceRoutes } from './modules/ambulance/ambulance.routes.ts';
import { mortuaryRoutes } from './modules/mortuary/mortuary.routes.ts';
import { crmRoutes } from './modules/crm/crm.routes.ts';
import { registerCrmFeedbackSource } from './modules/crm/index.ts';
import { portalService } from './modules/portal/index.ts';
import { qualityRoutes } from './modules/quality/quality.routes.ts';
import { hrRoutes } from './modules/hr/hr.routes.ts';
import { sysadminRoutes } from './modules/sysadmin/sysadmin.routes.ts';

import { requestTiming } from './common/request-timing.ts';

// Matches components/schemas/LiveResponse in openapi.yaml.
interface LiveResponse { status: 'ok' }

const openApiPath = new URL('../openapi.yaml', import.meta.url);

// Mounted in this order under /api/v1, after authenticate.
const v1Routers = [
  authRoutes,
  settingsRoutes,
  auditRoutes,
  patientsRoutes,
  staffRoutes,
  inventoryRoutes,
  billingRoutes,
  appointmentsRoutes,
  portalRoutes,
  opdRoutes,
  labRoutes,
  radiologyRoutes,
  pharmacyRoutes,
  bedsRoutes,
  ipdRoutes,
  emergencyRoutes,
  reportsRoutes,
  notificationsRoutes,
  frontdeskRoutes,
  icuRoutes,
  otRoutes,
  nursingRoutes,
  cssdRoutes,
  bloodbankRoutes,
  emrRoutes,
  misRoutes,
  aiRoutes,
  specialtyRoutes,
  accountsRoutes,
  insuranceRoutes,
  dietRoutes,
  housekeepingRoutes,
  assetsRoutes,
  ambulanceRoutes,
  mortuaryRoutes,
  crmRoutes,
  qualityRoutes,
  hrRoutes,
  sysadminRoutes,
];

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const allowedOrigin = new URL(env.CORS_ORIGIN).origin;

// Defence in depth on top of SameSite=strict cookies: a change sent by a browser must come from
// the web app. Browsers always send Origin on these; the web app's /api proxy forwards the
// browser's own Origin (CORS_ORIGIN, or the host the request came through). Requests without
// Origin (mobile, scripts with a Bearer token) are not affected. The public routes are left
// open: the website and the patient's link have no staff cookie to misuse.
export const sameOriginChanges: RequestHandler = (req, _res, next) => {
  const origin = req.header('origin');
  if (!origin || !CHANGES.has(req.method) || req.path.startsWith('/public/')) return next();
  let host: string | null = null;
  try {
    const parsed = new URL(origin);
    if (parsed.origin === allowedOrigin) return next();
    host = parsed.host;
  } catch {
    // "null" or garbage: refused below.
  }
  if (host && host === req.host) return next();
  next(new AppError(403, 'CSRF_ORIGIN', 'This request came from another website and was refused.'));
};

// The website and the patient's link: per IP, well above a person clicking around.
const publicLimiter = limiter({ windowMs: 60_000, limit: 120, message: 'Too many requests from this device. Wait a minute and try again.' });

export function createApp(): Express {
  const app = express();

  // The web app's /api proxy runs on the same machine or as a container on a private network;
  // trust its X-Forwarded-For so rate limits see the real client IP. The public HTTPS proxy in
  // front must set X-Forwarded-For itself.
  app.set('trust proxy', ['loopback', 'uniquelocal']);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(requestContext);
  app.use(requestTiming);
  // Liveness: the process answers. No database, so it is cheap enough to poll often (/api/health is readiness).
  app.get('/api/live', (_req, res: Response<LiveResponse>) => {
    res.json({ status: 'ok' });
  });
  app.use(pinoHttp({ logger, genReqId: (req) => (req as express.Request).ctx.requestId, serializers: requestLogSerializers, customErrorObject: requestErrorObject }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      // A table in a module schema, so a missing schema move or grant shows up, not just the connection.
      await prisma.$queryRaw`SELECT 1 FROM auth.auth_user LIMIT 1`;
      res.json({ status: 'ok', database: 'ok' });
    } catch {
      res.status(503).json({ status: 'error', database: 'unreachable' });
    }
  });

  // The API docs list every route; not published in production.
  if (env.NODE_ENV !== 'production') {
    const openApi = parseYaml(readFileSync(openApiPath, 'utf8'));
    app.get('/api/openapi.json', (_req, res) => {
      res.json(openApi);
    });
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApi));
  }

  const v1 = express.Router();
  v1.use(sameOriginChanges);
  v1.use('/public', publicLimiter);
  v1.use(authenticate);
  for (const router of v1Routers) v1.use(router);
  app.use('/api/v1', v1);

  registerOpdVisitCompletedHandler();
  registerPharmacyOpdVisitCompleted();
  registerNotificationHandlers();
  registerBillCancelledHandler();
  registerRadiologyOpdVisitCompleted();
  registerPatientsMergedHandlers();
  // A recorded death closes the open IPD stay (bed freed) and switches off portal links.
  registerPatientDeceasedHandlers();
  registerEmergencyPatientAdmitted();
  registerCrmFeedbackSource(async (ctx, query) => {
    const result = await portalService.listFeedback(ctx, query);
    return {
      data: result.data.map((f) => ({ id: f.id, patientId: f.patient.id, rating: f.rating, comment: f.comment, submittedAt: f.createdAt })),
      meta: result.meta,
    };
  });
  // Housekeeping raises a discharge clean when a bed is released.
  registerHousekeepingBedReleased();
  // Billing records the insurer's settlement as a payment on the claimed bill.
  registerBillingClaimSettled();
  // Accounts posts each supplier payment pharmacy records.
  registerAccountsSupplierPayments();
  // Accounts posts each sale on account and each payment received on one.
  registerAccountsPharmacyCredit();
  // Insurance refuses to let a bill under a live claim be cancelled.
  registerInsuranceBillCancelled();

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
