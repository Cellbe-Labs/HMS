import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/env.ts';
import { logger } from '../common/logger.ts';
import { Prisma, PrismaClient } from './generated/client.ts';
import { buildPgConfig } from './pg-config.ts';

export const prisma = new PrismaClient({
  // Every session runs in UTC. The adapter sends dates as UTC wall-clock text without an offset,
  // so a server whose time zone is, say, Asia/Kolkata would otherwise store every time 5.5 hours off.
  adapter: new PrismaPg(
    buildPgConfig(env.DATABASE_URL, {
      sslCa: env.DATABASE_SSL_CA,
      options: '-c TimeZone=UTC',
      pool: { max: env.DATABASE_POOL_MAX, statementTimeoutMs: env.DATABASE_STATEMENT_TIMEOUT_MS },
    }),
  ),
  log: [{ emit: 'event', level: 'query' }],
  // Prisma's default is 5 s per transaction. Finishing an OPD visit, a discharge or a goods receipt runs
  // several modules' handlers inside one transaction, which takes longer than that on a remote database,
  // and the request then failed with a 500 (P2028). 30 s matches the statement timeout.
  transactionOptions: { maxWait: 10_000, timeout: 30_000 },
});

// Slow queries: only the statement kind, table and time are logged. The SQL text and the
// parameters (patient data) are never written.
export function describeQuery(sql: string) {
  const operation = /^\s*(\w+)/.exec(sql)?.[1]?.toUpperCase() ?? 'UNKNOWN';
  const table = /\b(?:FROM|INTO|UPDATE)\s+(?:ONLY\s+)?("?[\w]+"?\."?[\w]+"?|"?[\w]+"?)/i.exec(sql)?.[1]?.replaceAll('"', '');
  return { operation, table: table ?? null };
}
prisma.$on('query', (event) => {
  if (event.duration >= env.SLOW_QUERY_MS) {
    logger.warn({ ...describeQuery(event.query), durationMs: event.duration }, 'Slow database query');
  }
});

// Repositories accept either the client or a transaction, so a service can run several
// repository calls inside one transaction.
export type Db = typeof prisma | Prisma.TransactionClient;

export * from './generated/enums.ts';
export { Prisma };
