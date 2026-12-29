import type { RequestHandler } from 'express';
import { env } from '../config/env.ts';
import { logger } from './logger.ts';

// Adds a Server-Timing header and warns about slow responses. Logs the route pattern (e.g.
// /api/v1/patients/:id), method, status and time only: never the real URL, query string or body.
export const requestTiming: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();
  const originalWriteHead = res.writeHead.bind(res) as (...args: unknown[]) => typeof res;
  res.writeHead = ((...args: unknown[]) => {
    if (!res.headersSent) res.setHeader('Server-Timing', `total;dur=${Number(process.hrtime.bigint() - start) / 1e6}`);
    return originalWriteHead(...args);
  }) as typeof res.writeHead;
  res.on('finish', () => {
    const ms = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
    if (ms < env.SLOW_REQUEST_MS) return;
    const route = req.route?.path ? `${req.baseUrl}${String(req.route.path)}` : 'unmatched';
    logger.warn({ requestId: req.ctx?.requestId, method: req.method, route, status: res.statusCode, durationMs: ms }, 'Slow request');
  });
  next();
};
