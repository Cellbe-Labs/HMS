// API-level checks of the cross-cutting rules: default deny, permissions, error shape.
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from './test/context.ts';
import { mockDbModule } from './test/mock-db.ts';

vi.mock('./database/client.ts', () => mockDbModule());
vi.mock('./audit/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./audit/index.ts')>()),
  auditService: { record: vi.fn(async () => undefined), recordMany: vi.fn(), list: vi.fn() },
}));
vi.mock('./modules/auth/session-cache.ts', () => ({
  loadSessionUser: vi.fn(),
  isSessionActive: vi.fn(async (sid: string) => sid !== 'ended-session'),
  forgetUser: vi.fn(),
  forgetAllUsers: vi.fn(),
  forgetSessions: vi.fn(),
}));
vi.mock('./modules/settings/settings.service.ts', () => ({
  LOGO_MAX_BYTES: 1024 * 1024,
  settingsService: { listTaxes: vi.fn(async () => ({ data: [] })), createTax: vi.fn() },
}));

const { createApp } = await import('./app.ts');
const { loadSessionUser } = await import('./modules/auth/session-cache.ts');
const { signAccessToken } = await import('./modules/auth/tokens.ts');
const { signPortalSession } = await import('./modules/portal/portal.service.ts');
const { auditService } = await import('./audit/index.ts');
const { logger } = await import('./common/logger.ts');
const { env } = await import('./config/env.ts');
const jwt = (await import('jsonwebtoken')).default;

const app = createApp();
const token = signAccessToken('u1', 'live-session');

function loginAs(permissions: string[], overrides = {}) {
  vi.mocked(loadSessionUser).mockResolvedValue(makeCtx(permissions, overrides).user);
}

beforeEach(() => {
  vi.mocked(loadSessionUser).mockResolvedValue(null);
});

describe('access control', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).get('/api/v1/settings/taxes');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: 'UNAUTHORIZED', message: expect.any(String), details: null });
  });

  it('returns 401 for a tampered token', async () => {
    loginAs(['settings.read']);
    const res = await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}x`);
    expect(res.status).toBe(401);
  });

  it('returns 403 without the permission', async () => {
    loginAs(['users.read']);
    const res = await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('allows a user with the permission', async () => {
    loginAs(['settings.read']);
    const res = await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [] });
  });

  it('blocks everything but the password change while a temporary password is in use', async () => {
    loginAs(['settings.read'], { mustChangePassword: true });
    const res = await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('refuses an access token whose session was ended', async () => {
    loginAs(['settings.read']);
    const ended = signAccessToken('u1', 'ended-session');
    const res = await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${ended}`);
    expect(res.status).toBe(401);
  });

  it('refuses an access token without a session id', async () => {
    loginAs(['settings.read']);
    const noSid = jwt.sign({}, env.JWT_ACCESS_SECRET, { subject: 'u1', issuer: 'hospita-api', audience: 'hospital-staff', algorithm: 'HS256', expiresIn: 60 });
    const res = await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${noSid}`);
    expect(res.status).toBe(401);
  });

  it('never accepts a patient portal token as a staff token', async () => {
    loginAs(['settings.read']);
    const portal = signPortalSession('u1');
    expect((await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${portal}`)).status).toBe(401);
    expect((await request(app).get('/api/v1/settings/taxes').set('Cookie', `hs_access=${portal}`)).status).toBe(401);
    // Nor a token signed with the staff key but without the staff audience.
    const forged = jwt.sign({ sid: 'live-session' }, env.JWT_ACCESS_SECRET, { subject: 'u1', issuer: 'hospita-api', audience: 'hospital-portal', algorithm: 'HS256' });
    expect((await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
  });

  it('audits a refused permission and logs it as suspicious, without the query string', async () => {
    const warn = vi.spyOn(logger, 'warn');
    loginAs(['users.read']);
    const res = await request(app).get('/api/v1/settings/taxes?search=Anita').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ ip: expect.any(String) }),
      expect.objectContaining({ action: 'access_denied', entity: 'access', summary: 'GET /settings/taxes: needs settings.read' }),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'FORBIDDEN', method: 'GET', path: '/api/v1/settings/taxes', userId: expect.any(String), ip: expect.any(String), requestId: expect.any(String) }),
      'Request refused',
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Anita');
  });

  it('reads the access token from the cookie too', async () => {
    loginAs(['settings.read']);
    const res = await request(app).get('/api/v1/settings/taxes').set('Cookie', `hs_access=${token}`);
    expect(res.status).toBe(200);
  });
});

describe('errors', () => {
  it('returns field errors as VALIDATION_ERROR', async () => {
    loginAs(['settings.masters.manage']);
    const res = await request(app).post('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}`).send({ name: '', rateBasisPoints: 1.5 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['name', 'rateBasisPoints']);
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BAD_REQUEST');
  });

  it('returns 404 in the standard shape for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', details: null });
  });

  it('sends a request id on every response', async () => {
    const res = await request(app).get('/api/v1/nope');
    expect(res.headers['x-request-id']).toEqual(expect.any(String));
  });
});

describe('cross-site changes', () => {
  const post = () => request(app).post('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}`).send({ name: '' });

  it('refuses a change sent from another website', async () => {
    loginAs(['settings.masters.manage']);
    for (const origin of ['https://evil.example', 'null']) {
      const res = await post().set('Origin', origin);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('CSRF_ORIGIN');
    }
  });

  it('allows the web app origin, the host the request came through, and no Origin at all', async () => {
    loginAs(['settings.masters.manage']);
    expect((await post().set('Origin', env.CORS_ORIGIN)).body.code).toBe('VALIDATION_ERROR');
    // The web app proxy keeps the browser Origin and sends the browser Host as X-Forwarded-Host.
    expect((await post().set('Origin', 'https://hospital.example.org').set('X-Forwarded-Host', 'hospital.example.org')).body.code).toBe('VALIDATION_ERROR');
    expect((await post()).body.code).toBe('VALIDATION_ERROR');
  });

  it('leaves reads and the public routes alone', async () => {
    loginAs(['settings.read']);
    expect((await request(app).get('/api/v1/settings/taxes').set('Authorization', `Bearer ${token}`).set('Origin', 'https://evil.example')).status).toBe(200);
    const res = await request(app).post('/api/v1/public/portal/logout').set('Origin', 'https://evil.example');
    expect(res.body?.code).not.toBe('CSRF_ORIGIN');
  });
});

describe('API docs', () => {
  it('are served outside production', async () => {
    expect((await request(app).get('/api/openapi.json')).status).toBe(200);
  });
});

describe('client IP', () => {
  it('trusts X-Forwarded-For from the web container on a private network, not from the internet', () => {
    const trusted = app.get('trust proxy fn') as (addr: string, hop: number) => boolean;
    expect(trusted('127.0.0.1', 0)).toBe(true);
    expect(trusted('172.18.0.3', 0)).toBe(true);
    expect(trusted('10.0.0.5', 0)).toBe(true);
    expect(trusted('203.0.113.9', 0)).toBe(false);
  });
});
