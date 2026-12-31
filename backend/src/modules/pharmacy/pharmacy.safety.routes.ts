import multer from 'multer';
import type { GuardedRouter } from '../../common/router.ts';
import { uploadLimiter } from '../../common/rate-limit.ts';
import { env } from '../../config/env.ts';
import { safetyController as c } from './pharmacy.safety.controller.ts';

const read = { permission: 'pharmacy.read' } as const;
const manage = { permission: 'pharmacy.medicines.manage' } as const;
const dispense = { permission: 'pharmacy.dispense' } as const;
const external = { permission: 'pharmacy.external_rx.manage' } as const;

// Prescription images are held in memory only long enough to check their type and store them.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });

// Clinical safety (step 6): interaction table, dose and age limits, the basket check, counselling,
// outside prescriptions, pending balances and the dispense worklist badge.
export function registerSafetyRoutes(r: GuardedRouter) {
  r.get('/pharmacy/interactions', read, c.listInteractions);
  r.post('/pharmacy/interactions', manage, c.createInteraction);
  r.patch('/pharmacy/interactions/:id', manage, c.updateInteraction);
  r.get('/pharmacy/medicines/:id/safety', read, c.getMedicineSafety);
  r.put('/pharmacy/medicines/:id/safety', manage, c.saveMedicineSafety);
  r.post('/pharmacy/safety-check', dispense, c.check);
  r.get('/pharmacy/sales/:id/counselling', read, c.counselling);

  r.get('/pharmacy/external-prescriptions', read, c.listExternal);
  r.post('/pharmacy/external-prescriptions', external, c.createExternal);
  r.get('/pharmacy/external-prescriptions/:id', read, c.getExternal);
  r.put('/pharmacy/external-prescriptions/:id/document', external, uploadLimiter, upload.single('file'), c.uploadExternalDocument);
  r.get('/pharmacy/external-prescriptions/:id/document', read, c.openExternalDocument);

  r.get('/pharmacy/pending-items', dispense, c.listPending);
  r.post('/pharmacy/pending-items/:id/close', dispense, c.closePending);
  r.get('/pharmacy/worklist-summary', dispense, c.worklistSummary);
}
