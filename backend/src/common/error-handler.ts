import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { Prisma } from '../database/client.ts';
import { describeConnectionProblem } from '../database/connection-problem.ts';
import { AppError } from './errors.ts';
import { logger } from './logger.ts';

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}.`, details: null });
};

// Refused logins, permissions and rate limits are what probing looks like: one warn line each,
// with who and where, never the query string, headers or body.
const SUSPICIOUS = new Set([401, 403, 429]);
function logSuspicious(req: Request, status: number, code: string) {
  if (!SUSPICIOUS.has(status)) return;
  logger.warn(
    { requestId: req.ctx?.requestId, userId: req.ctx?.user?.id ?? null, ip: req.ctx?.ip ?? req.ip ?? null, code, method: req.method, path: req.originalUrl.split('?')[0] },
    'Request refused',
  );
}

// Only what identifies an unexpected error. Prisma errors carry the query and its arguments
// (patient data) in the message and meta, so neither is logged in full.
// The columns of a unique constraint that was hit: Prisma gives them as meta.target, and the pg driver
// adapter only names the index (settings_department_branch_id_code_key), whose last part is the column.
export function uniqueFields(meta: unknown): string[] | null {
  const m = (meta ?? {}) as { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } } };
  if (Array.isArray(m.target)) return m.target.map(String);
  if (typeof m.target === 'string') return [m.target];
  const constraint = m.driverAdapterError?.cause?.constraint;
  if (constraint?.fields?.length) return constraint.fields;
  return constraint?.index ? [constraint.index] : null;
}

export function errorSummary(err: unknown) {
  const e = (err ?? {}) as { name?: unknown; code?: unknown; message?: unknown };
  const message = typeof e.message === 'string' ? e.message.trim().split('\n')[0]!.slice(0, 200) : undefined;
  return { name: typeof e.name === 'string' ? e.name : typeof err, code: typeof e.code === 'string' ? e.code : undefined, message };
}

// The one place errors become HTTP responses, always as { code, message, details }.
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError) {
    logSuspicious(req, err.status, err.code);
    res.status(err.status).json({ code: err.code, message: err.message, details: err.details ?? null });
    return;
  }

  if (err instanceof z.ZodError) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Some fields are missing or invalid.',
      details: err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
    return;
  }

  // Malformed JSON body from express.json().
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ code: 'BAD_REQUEST', message: 'Request body is not valid JSON.', details: null });
    return;
  }

  if (err instanceof multer.MulterError) {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({
      code: tooLarge ? 'FILE_TOO_LARGE' : 'BAD_UPLOAD',
      message: tooLarge ? 'The file is too large. Upload a smaller file or scan at a lower resolution.' : 'Upload one file in the "file" field.',
      details: null,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    res.status(409).json({
      code: 'CONFLICT',
      message: 'A record with the same value already exists.',
      details: { fields: uniqueFields(err.meta) },
    });
    return;
  }

  // A transaction that ran out of time or could not start: nothing was saved, so it is safe to try again.
  if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2028' || err.code === 'P2034')) {
    logger.error({ code: err.code, requestId: req.ctx?.requestId }, 'Transaction timed out or conflicted');
    res.status(503).json({
      code: 'TRY_AGAIN',
      message: 'That took too long and nothing was saved. Try again.',
      details: { requestId: req.ctx?.requestId ?? null },
    });
    return;
  }

  // An update whose where (id + version) no longer matches: someone saved first.
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
    res.status(409).json({
      code: 'STALE_RECORD',
      message: 'Someone else changed or removed this record while you were editing. Reload to see the latest.',
      details: null,
    });
    return;
  }

  // The database is down or not set up: one line saying how to fix it, not a stack trace.
  const connectionProblem = describeConnectionProblem(err);
  if (connectionProblem) {
    logger.error({ requestId: req.ctx?.requestId }, connectionProblem);
    res.status(503).json({
      code: 'DATABASE_UNAVAILABLE',
      message: 'Hospital cannot reach its database right now. Try again in a minute, and contact IT if it keeps happening.',
      details: { requestId: req.ctx?.requestId ?? null },
    });
    return;
  }

  logger.error({ error: errorSummary(err), requestId: req.ctx?.requestId }, 'Unhandled error');
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong. Try again, and contact IT if it keeps happening.',
    details: { requestId: req.ctx?.requestId ?? null },
  });
};
