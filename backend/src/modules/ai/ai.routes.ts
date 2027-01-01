import multer from 'multer';
import { uploadLimiter } from '../../common/rate-limit.ts';
import { createRouter } from '../../common/router.ts';
import { env } from '../../config/env.ts';
import { aiController as c } from './ai.controller.ts';

const r = createRouter();
// A report is held in memory only while the model reads it; it is never stored.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });
const use = { permission: 'ai.use' } as const;
const usage = { permission: 'ai.usage.read' } as const;

// Any logged-in user may ask whether AI helpers are on, so screens can hide their buttons.
r.get('/ai/status', 'authenticated', c.status);

r.post('/ai/drafts/discharge-summary', use, c.dischargeSummary);
r.post('/ai/drafts/consult-note', use, c.consultNote);
r.post('/ai/drafts/lab-explanation', use, c.labExplanation);

// Whoever may enter lab results may have a report read into them; nothing is saved by this call.
r.post('/ai/drafts/lab-results', { permission: 'lab.results.enter' }, uploadLimiter, upload.single('file'), c.labResults);

r.get('/ai/requests', usage, c.listRequests);
r.get('/ai/usage', usage, c.usage);

export const aiRoutes = r.router;
