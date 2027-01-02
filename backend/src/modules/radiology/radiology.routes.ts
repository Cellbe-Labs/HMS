import multer from 'multer';
import { uploadLimiter } from '../../common/rate-limit.ts';
import { createRouter } from '../../common/router.ts';
import { env } from '../../config/env.ts';
import { radiologyController as c } from './radiology.controller.ts';

const r = createRouter();
// Files are held in memory only long enough to check their type and store them.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });
const read = { permission: 'radiology.read' } as const;
const order = { permission: 'radiology.orders.create' } as const;
const write = { permission: 'radiology.reports.write' } as const;
const verify = { permission: 'radiology.reports.verify' } as const;
// Scheduling and marking performed is technician work; radiologists may do it too.
const work = { anyPermission: ['radiology.reports.write', 'radiology.orders.create'] } as const;

r.get('/radiology/orders', { anyPermission: ['radiology.read', 'radiology.orders.status.read'] }, c.listOrders);
r.post('/radiology/orders', order, c.createOrder);
r.get('/radiology/orders/:id', read, c.getOrder);
r.get('/radiology/orders/:id/files', read, c.listFiles);
r.post('/radiology/orders/:id/files', work, uploadLimiter, upload.single('file'), c.uploadFile);
r.get('/radiology/orders/:id/files/:fileId', read, c.openFile);
r.post('/radiology/orders/:id/schedule', work, c.schedule);
r.post('/radiology/orders/:id/perform', work, c.perform);
r.post('/radiology/orders/:id/cancel', order, c.cancel);
r.post('/radiology/orders/:id/report', write, c.saveReport);
r.post('/radiology/orders/:id/verify', verify, c.verify);
r.post('/radiology/orders/:id/addenda', verify, c.addAddendum);

export const radiologyRoutes = r.router;
