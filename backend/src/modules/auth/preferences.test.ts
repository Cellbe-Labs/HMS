import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockDbModule } from '../../test/mock-db.ts';
import { makeCtx } from '../../test/context.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() }, diffChanges: vi.fn() }));
vi.mock('../settings/index.ts', () => ({ settingsService: { getHospitalSummary: vi.fn() } }));
vi.mock('./auth.repository.ts', () => ({ authRepository: { getPreferences: vi.fn(), setPreferences: vi.fn() } }));
vi.mock('./session-cache.ts', () => ({ forgetUser: vi.fn(), forgetSessions: vi.fn() }));

const { authService } = await import('./auth.service.ts');
const { preferencesBody } = await import('./preferences.schemas.ts');
const { authRepository: repo } = await import('./auth.repository.ts');

beforeEach(() => vi.clearAllMocks());

describe('preferencesBody', () => {
  it('fills defaults', () => {
    expect(preferencesBody.parse({})).toEqual({ startPage: null, textSize: 'normal', language: 'en' });
  });
  it('accepts a path, size and language', () => {
    expect(preferencesBody.parse({ startPage: '/opd/queue', textSize: 'large', language: 'hi' }).textSize).toBe('large');
  });
  it('rejects a full URL, odd size or language', () => {
    expect(preferencesBody.safeParse({ startPage: 'https://evil.example' }).success).toBe(false);
    expect(preferencesBody.safeParse({ startPage: '//evil.example' }).success).toBe(false);
    expect(preferencesBody.safeParse({ textSize: 'huge' }).success).toBe(false);
    expect(preferencesBody.safeParse({ language: 'fr' }).success).toBe(false);
  });
});

describe('authService preferences', () => {
  const ctx = makeCtx();
  it('returns defaults when nothing is stored or the stored value is damaged', async () => {
    vi.mocked(repo.getPreferences).mockResolvedValueOnce({});
    expect(await authService.getPreferences(ctx)).toEqual({ startPage: null, textSize: 'normal', language: 'en' });
    vi.mocked(repo.getPreferences).mockResolvedValueOnce({ textSize: 'bogus' });
    expect((await authService.getPreferences(ctx)).textSize).toBe('normal');
  });
  it('saves for the logged-in user only', async () => {
    const input = { startPage: '/opd', textSize: 'small' as const, language: 'hi' as const };
    expect(await authService.setPreferences(ctx, input)).toEqual(input);
    expect(repo.setPreferences).toHaveBeenCalledWith(ctx.user.id, input);
  });
});
