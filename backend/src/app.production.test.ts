// The app as built with NODE_ENV=production: no published API docs.
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { mockDbModule } from './test/mock-db.ts';

vi.mock('./database/client.ts', () => mockDbModule());
vi.mock('./config/env.ts', async (importOriginal) => {
  const { env } = await importOriginal<typeof import('./config/env.ts')>();
  return { env: { ...env, NODE_ENV: 'production', LOG_LEVEL: 'silent', COOKIE_SECURE: true } };
});

const { createApp } = await import('./app.ts');
const app = createApp();

describe('in production', () => {
  it('does not serve the API docs', async () => {
    expect((await request(app).get('/api/openapi.json')).status).toBe(404);
    expect((await request(app).get('/api/docs/')).status).toBe(404);
  });
});
