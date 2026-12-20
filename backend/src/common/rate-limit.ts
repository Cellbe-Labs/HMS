import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../config/env.ts';
import { AppError } from './errors.ts';

interface LimiterOptions {
  windowMs: number;
  limit: number;
  // Shown to the user when the limit is reached.
  message: string;
  // Who is counted; the caller's IP by default.
  key?: (req: Request) => string;
  // The limit under NODE_ENV=test (default 1000, so suites can call a route freely).
  testLimit?: number;
}

// The client's IP as express-rate-limit expects it (IPv6 grouped by /56).
export const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? 'unknown');

// A rate limiter that answers 429 TOO_MANY_REQUESTS through the error handler, so every hit is
// logged as suspicious activity.
export function limiter({ windowMs, limit, message, key, testLimit = 1000 }: LimiterOptions) {
  return rateLimit({
    windowMs,
    limit: env.NODE_ENV === 'test' ? testLimit : limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(key ? { keyGenerator: key } : {}),
    handler: (_req, _res, next) => next(new AppError(429, 'TOO_MANY_REQUESTS', message)),
  });
}

// Per logged-in user (IP when there is none), against filling the disk or the scanner queue.
// For every route that takes a file: put it after the access rule, before multer.
export const uploadLimiter = limiter({
  windowMs: 60_000,
  limit: 30,
  message: 'Too many uploads in a minute. Wait a moment and try again.',
  key: (req) => (req.ctx?.user ? `user:${req.ctx.user.id}` : ipKey(req)),
});

