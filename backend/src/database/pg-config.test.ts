import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMigrationUrl, buildPgConfig } from './pg-config.ts';

describe('pg-config', () => {
  it('sets pool limits, keep-alive and statement timeout', () => {
    const cfg = buildPgConfig('postgresql://u:p@localhost:5432/db', { pool: { max: 7, statementTimeoutMs: 15000 } });
    expect(cfg).toMatchObject({ max: 7, connectionTimeoutMillis: 10000, idleTimeoutMillis: 600000, keepAlive: true, statement_timeout: 15000 });
    expect(buildPgConfig('postgresql://u:p@localhost:5432/db').max).toBe(10);
  });

  it('leaves local URLs without sslmode untouched', () => {
    const url = 'postgresql://hospital_app:secret@localhost:5432/Hospital';
    const cfg = buildPgConfig(url, { options: '-c TimeZone=UTC' });

    expect(cfg.connectionString).toBe(url);
    expect(cfg.options).toBe('-c TimeZone=UTC');
    expect(cfg.ssl).toBeUndefined();
  });

  it('converts sslmode=require without CA into explicit rejectUnauthorized=false without pg sslmode warning', () => {
    const url = 'postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb?sslmode=require';
    const cfg = buildPgConfig(url, { options: '-c TimeZone=UTC' });

    expect(cfg.connectionString).toBe('postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb');
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });
    expect(cfg.options).toBe('-c TimeZone=UTC');
  });

  it('verifies certificate against inline PEM CA when DATABASE_SSL_CA is provided', () => {
    const url = 'postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb?sslmode=require';
    const pem = '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----';
    const cfg = buildPgConfig(url, { sslCa: pem });

    expect(cfg.connectionString).toBe('postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb');
    expect(cfg.ssl).toEqual({
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
      rejectUnauthorized: true,
    });
  });

  it('loads CA certificate from a file path when DATABASE_SSL_CA points to disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pg-config-'));
    try {
      const caPath = join(dir, 'ca.pem');
      writeFileSync(caPath, '-----BEGIN CERTIFICATE-----\nFILE\n-----END CERTIFICATE-----\n', 'utf8');

      const cfg = buildPgConfig('postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb?sslmode=require', {
        sslCa: caPath,
      });

      expect(cfg.ssl).toEqual({
        ca: '-----BEGIN CERTIFICATE-----\nFILE\n-----END CERTIFICATE-----\n',
        rejectUnauthorized: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('leaves sslmode=disable and sslmode=verify-full without CA untouched', () => {
    const disabled = buildPgConfig('postgresql://user:pass@host:5432/db?sslmode=disable');
    expect(disabled.ssl).toBeUndefined();

    const strict = buildPgConfig('postgresql://user:pass@host:5432/db?sslmode=verify-full');
    expect(strict.connectionString).toBe('postgresql://user:pass@host:5432/db?sslmode=verify-full');
    expect(strict.ssl).toBeUndefined();
  });

  it('prepares migration URLs for Prisma schema-engine with sslmode=require', () => {
    const aiven = 'postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb?sslmode=require';
    expect(buildMigrationUrl(aiven)).toBe(`${aiven}&sslaccept=accept_invalid_certs`);

    const local = 'postgresql://postgres:root@localhost:5432/Hospital';
    expect(buildMigrationUrl(local)).toBe(local);
  });

  it('refuses an unverified TLS connection in production, and allows a verified one', () => {
    const url = 'postgres://avnadmin:secret@pg-demo.aivencloud.com:15160/defaultdb?sslmode=require';
    expect(() => buildPgConfig(url, { production: true })).toThrow(/DATABASE_SSL_CA/);
    expect(() => buildPgConfig('postgres://a:b@db.example.org/x?sslaccept=accept_invalid_certs', { production: true })).toThrow(/verify/);
    const pem = '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----';
    expect(buildPgConfig(url, { sslCa: pem, production: true }).ssl).toMatchObject({ rejectUnauthorized: true });
    expect(buildPgConfig('postgres://a:b@db.example.org/x?sslmode=verify-full', { production: true }).ssl).toBeUndefined();
    // Development keeps working without a CA.
    expect(buildPgConfig(url, { production: false }).ssl).toEqual({ rejectUnauthorized: false });
  });
});
