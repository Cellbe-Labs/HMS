import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler, errorSummary } from './error-handler.ts';
import { unauthorized } from './errors.ts';
import { logger } from './logger.ts';

function appThrowing(err: unknown) {
  const app = express();
  app.use((req, _res, next) => {
    req.ctx = { requestId: 'req-12345678', ip: '10.0.0.9', userAgent: null, user: null, sessionId: null };
    next();
  });
  app.get('/boom', () => {
    throw err;
  });
  app.use(errorHandler);
  return app;
}

describe('error handler logging', () => {
  it('logs only the name, code and first line of an unexpected error', async () => {
    const error = vi.spyOn(logger, 'error');
    const err = Object.assign(new Error(`Invalid prisma.patient.create() invocation:\n  data: { fullName: "Anita Sharma", phone: "9876543210" }`), {
      name: 'PrismaClientValidationError',
      code: 'P2009',
      meta: { args: { fullName: 'Anita Sharma' } },
    });
    const res = await request(appThrowing(err)).get('/boom');
    expect(res.status).toBe(500);
    expect(error).toHaveBeenCalledWith(
      { error: { name: 'PrismaClientValidationError', code: 'P2009', message: 'Invalid prisma.patient.create() invocation:' }, requestId: 'req-12345678' },
      'Unhandled error',
    );
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/Anita|9876543210/);
  });

  it('trims a long message to 200 characters', () => {
    expect(errorSummary(new Error('x'.repeat(500))).message).toHaveLength(200);
    expect(errorSummary('a string')).toEqual({ name: 'string', code: undefined, message: undefined });
  });

  it('logs a refused login as suspicious, with the path but no query string', async () => {
    const warn = vi.spyOn(logger, 'warn');
    await request(appThrowing(unauthorized())).get('/boom?search=Anita');
    expect(warn).toHaveBeenCalledWith(
      { requestId: 'req-12345678', userId: null, ip: '10.0.0.9', code: 'UNAUTHORIZED', method: 'GET', path: '/boom' },
      'Request refused',
    );
  });
});
