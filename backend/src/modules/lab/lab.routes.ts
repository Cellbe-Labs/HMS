import { uploadLimiter } from '../../common/rate-limit.ts';
import multer from 'multer';
import { env } from '../../config/env.ts';
import { createRouter } from '../../common/router.ts';
import { labController as c } from './lab.controller.ts';

const r = createRouter();
// Outside lab reports are held in memory only long enough to check their type and store them.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });

// Tests master
r.get('/lab/tests', { permission: 'lab.read' }, c.listTests);
r.post('/lab/tests', { permission: 'lab.tests.manage' }, c.createTest);
r.get('/lab/tests/:id', { permission: 'lab.read' }, c.getTest);
r.patch('/lab/tests/:id', { permission: 'lab.tests.manage' }, c.updateTest);

// Packages / panels
r.get('/lab/packages', { permission: 'lab.read' }, c.listPackages);
r.post('/lab/packages', { permission: 'lab.packages.manage' }, c.createPackage);
r.get('/lab/packages/:id', { permission: 'lab.read' }, c.getPackage);
r.patch('/lab/packages/:id', { permission: 'lab.packages.manage' }, c.updatePackage);

// Orders worklist & flow
r.get('/lab/orders', { anyPermission: ['lab.read', 'lab.orders.status.read'] }, c.listOrders);
r.post('/lab/orders', { permission: 'lab.orders.create' }, c.createOrder);
r.get('/lab/orders/:id', { permission: 'lab.read' }, c.getOrder);
r.post('/lab/orders/:id/cancel', { permission: 'lab.orders.create' }, c.cancelOrder);
r.post('/lab/orders/:id/collect', { permission: 'lab.samples.collect' }, c.collectSample);
r.post('/lab/orders/:id/results', { permission: 'lab.results.enter' }, c.enterResults);
r.post('/lab/orders/:id/verify', { permission: 'lab.results.verify' }, c.verifyOrder);
r.post('/lab/orders/:id/correct', { permission: 'lab.results.verify' }, c.correctResult);
r.post('/lab/orders/:id/outsource', { permission: 'lab.outsource.manage' }, c.outsourceItems);
r.post('/lab/orders/:id/outsource/receive', { permission: 'lab.outsource.manage' }, c.receiveOutsourced);
r.post('/lab/orders/:id/items/:itemId/outside-report', { permission: 'lab.outsource.manage' }, uploadLimiter, upload.single('file'), c.uploadOutsideReport);
r.get('/lab/orders/:id/items/:itemId/outside-report', { permission: 'lab.read' }, c.openOutsideReport);
// The printout from the lab machine, kept with the order.
r.get('/lab/orders/:id/reports', { permission: 'lab.read' }, c.listOrderReports);
r.post('/lab/orders/:id/reports', { permission: 'lab.results.enter' }, uploadLimiter, upload.single('file'), c.uploadOrderReport);
r.get('/lab/orders/:id/reports/:reportId', { permission: 'lab.read' }, c.openOrderReport);

export const labRoutes = r.router;

