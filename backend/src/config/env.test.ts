import { describe, expect, it } from 'vitest';
import { isWeakSecret, parseEnv } from './env.ts';

const base = {
  DATABASE_URL: 'postgresql://test:test@localhost:5432/hospital_test',
  JWT_ACCESS_SECRET: 'q8Zr2LmX7vNc4TbY1wKs9PdF3hJg6uEa',
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};
const production = { ...base, NODE_ENV: 'production', COOKIE_SECURE: 'true' };

describe('environment checks', () => {
  it('accepts a development setup without HTTPS cookies', () => {
    const env = parseEnv({ ...base, NODE_ENV: 'development' });
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.AUTO_MIGRATE).toBe(true);
  });

  it('refuses production without COOKIE_SECURE=true', () => {
    expect(() => parseEnv({ ...production, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
  });

  it('refuses a placeholder or low-variety JWT secret in production', () => {
    expect(() => parseEnv({ ...production, JWT_ACCESS_SECRET: 'change-me-to-a-long-random-string-please' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => parseEnv({ ...production, JWT_ACCESS_SECRET: 'abababababababababababababababab' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(parseEnv(production).NODE_ENV).toBe('production');
  });

  it('flags weak secrets', () => {
    expect(isWeakSecret('my-example-key-1234567890abcdefghij')).toBe(true);
    expect(isWeakSecret('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(true);
    expect(isWeakSecret(base.JWT_ACCESS_SECRET)).toBe(false);
  });

  it('does not migrate on boot in production unless asked', () => {
    expect(parseEnv(production).AUTO_MIGRATE).toBe(false);
    expect(parseEnv({ ...production, AUTO_MIGRATE: 'true' }).AUTO_MIGRATE).toBe(true);
  });

  it('needs ANTHROPIC_API_KEY when AI is switched on', () => {
    expect(() => parseEnv({ ...base, AI_FEATURES_ENABLED: 'true' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(parseEnv({ ...base, AI_FEATURES_ENABLED: 'true', ANTHROPIC_API_KEY: 'k' }).AI_FEATURES_ENABLED).toBe(true);
  });

  it('needs CORS_ORIGIN to be a URL', () => {
    expect(() => parseEnv({ ...base, CORS_ORIGIN: '*' })).toThrow(/CORS_ORIGIN/);
    expect(parseEnv({ ...base, CORS_ORIGIN: 'https://hospital.example.org' }).CORS_ORIGIN).toBe('https://hospital.example.org');
  });
});
