import { pino } from 'pino';
import { env } from '../config/env.ts';

// Logs never contain patient data. Request lines keep only what is needed to trace a problem:
// method, path without its query string (searches carry names and phone numbers), status,
// timing, request id and the caller's IP. No headers, bodies or query parameters.
// Field names that never reach a log line, at the top level and up to three levels down.
const SENSITIVE_KEYS = [
  'password', 'passwordHash', 'temporaryPassword', 'newPassword', 'currentPassword',
  'token', 'accessToken', 'refreshToken', 'authorization', 'cookie', 'apiKey',
  'idProof', 'idProofNumber', 'phone', 'email', 'fullName', 'firstName', 'lastName',
  'dateOfBirth', 'address', 'search',
];
export const REDACT_PATHS = [
  'req.headers', 'req.query', 'req.body', 'res.headers',
  // Prisma errors carry the query arguments (patient data) in meta.
  'err.meta', '*.meta',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`, `*.*.*.${key}`]),
];

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: {
    // Defence in depth, in case something logs an object directly.
    paths: REDACT_PATHS,
    remove: true,
  },
  ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
});

interface SerializedRequest {
  id?: unknown;
  method?: string;
  url?: string;
  remoteAddress?: string;
}

// Used by pino-http for every request log line.
export const requestLogSerializers = {
  req: (req: SerializedRequest) => ({
    id: req.id,
    method: req.method,
    path: (req.url ?? '').split('?')[0],
    ip: req.remoteAddress,
  }),
  res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
};

// pino-http attaches a made-up Error("failed with status code 500") to every 5xx request line.
// The error handler has already logged the real error under the same request id, so the
// request line keeps only method, path, status and timing. A real error pino-http caught
// itself (a broken response stream) is kept.
export function requestErrorObject(
  _req: unknown,
  res: { statusCode: number },
  error: Error,
  value: Record<string, unknown>,
): Record<string, unknown> {
  if (error.message !== `failed with status code ${res.statusCode}`) return value;
  const { err: _synthetic, ...rest } = value;
  return rest;
}
