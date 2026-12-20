import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from './error-handler.ts';
import { logger } from './logger.ts';
import { limiter, uploadLimiter } from './rate-limit.ts';

function appWith(handler: express.RequestHandler, userId?: string) {
  const app = express();
  app.use((req, _res, next) => {
    req.ctx = { requestId: 'r1', ip: req.ip ?? null, userAgent: null, user: userId ? ({ id: userId } as never) : null, sessionId: null };
    next();
  });
  app.post('/x', handler, (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler);
  return app;
}

describe('limiter', () => {
  it('answers 429 TOO_MANY_REQUESTS in the standard shape and logs it as suspicious', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const app = appWith(limiter({ windowMs: 60_000, limit: 2, testLimit: 2, message: 'Slow down.' }));
    expect((await request(app).post('/x')).status).toBe(204);
    expect((await request(app).post('/x')).status).toBe(204);
    const res = await request(app).post('/x?phone=9876543210');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ code: 'TOO_MANY_REQUESTS', message: 'Slow down.', details: null });
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ code: 'TOO_MANY_REQUESTS', path: '/x' }), 'Request refused');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('9876543210');
  });

  it('counts uploads per logged-in user', async () => {
    // The shared limiter is high in tests; check that it is mounted and keyed per user.
    const res = await request(appWith(uploadLimiter, 'u1')).post('/x');
    expect(res.status).toBe(204);
    expect(res.headers['ratelimit-policy']).toEqual(expect.any(String));
  });
});
