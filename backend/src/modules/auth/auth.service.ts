import { preferencesBody, type Preferences } from './preferences.schemas.ts';
import { randomUUID } from 'node:crypto';
import { auditService } from '../../audit/index.ts';
import { env } from '../../config/env.ts';
import { AppError, badRequest, unauthorized } from '../../common/errors.ts';
import type { AuthedContext, RequestContext } from '../../common/request-context.ts';
import { prisma, type Db } from '../../database/client.ts';
import { settingsService } from '../settings/index.ts';
import { authRepository as repo, type MeUser } from './auth.repository.ts';
import type { ChangePasswordInput, LoginInput } from './auth.schemas.ts';
import { hashPassword, temporaryPasswordExpiresAt, verifyPassword } from './passwords.ts';
import { forgetSessions, forgetUser } from './session-cache.ts';
import { hashToken, newRefreshToken, signAccessToken } from './tokens.ts';

// Two tabs refreshing at the same moment both send the same token. A token reused within this
// window is treated as that race, not as theft. Kept short: inside it a copied token still works.
export const REFRESH_REUSE_GRACE_MS = 5_000;

// Wrong passwords per IP, kept beside the per-account count. Once one IP has failed this often
// in the window, its failures stop counting towards account locks: one device cannot keep
// arbitrary staff locked out (the per-IP login rate limit still slows it down).
const ipFailures = new Map<string, { count: number; resetAt: number }>();
const ipFailureLimit = () => Math.max(env.LOGIN_MAX_FAILED_ATTEMPTS * 2, 10);

// Counts this failure and says whether it may count towards the account lock.
export function noteIpFailure(ip: string | null, now = Date.now()) {
  const key = ip ?? 'unknown';
  if (ipFailures.size > 10_000) for (const [k, v] of ipFailures) if (v.resetAt <= now) ipFailures.delete(k);
  let entry = ipFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + env.LOGIN_LOCK_MINUTES * 60_000 };
    ipFailures.set(key, entry);
  }
  entry.count += 1;
  return entry.count <= ipFailureLimit();
}
export const resetIpFailures = () => ipFailures.clear();

// "pr***@hospital.local": enough to spot a pattern in the audit log, without storing what was
// typed (often a password typed into the email box, or someone else's address).
export function maskEmail(input: string) {
  const at = input.lastIndexOf('@');
  const local = at >= 0 ? input.slice(0, at) : input;
  const domain = at >= 0 ? input.slice(at + 1).slice(0, 100) : '';
  return `${local.slice(0, 2)}***${domain ? `@${domain}` : ''}`;
}

const invalidCredentials = () => unauthorized('Email or password is incorrect.', 'INVALID_CREDENTIALS');
const sessionExpired = () => unauthorized('Your session has ended. Log in again.', 'SESSION_EXPIRED');
const accountLocked = (minutes: number) => {
  const wait = minutes >= 60 ? `${Math.ceil(minutes / 60)} hr` : `${minutes} min`;
  return new AppError(
    401,
    'ACCOUNT_LOCKED',
    `Account is locked. Try again in ${wait} or ask an admin to unlock or reset your password.`,
    { retryAfterMinutes: minutes },
  );
};

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  sessionExpiresAt: Date;
}

async function issueTokens(ctx: RequestContext, userId: string, familyId: string, sessionExpiresAt: Date, db: Db = prisma): Promise<IssuedSession> {
  const refreshToken = newRefreshToken();
  await repo.createRefreshToken(
    { userId, familyId, tokenHash: hashToken(refreshToken), expiresAt: sessionExpiresAt, ip: ctx.ip, userAgent: ctx.userAgent },
    db,
  );
  return { accessToken: signAccessToken(userId, familyId), refreshToken, sessionExpiresAt };
}

// GET /auth/me body (openapi MeResponse).
export interface MeResponse {
  user: MeUser;
  permissions: string[];
  hospital: { name: string; timezone: string; currency: string; sessionIdleMinutes: number };
  preferences: Preferences;
}

// Missing or damaged stored values fall back to the defaults.
function parsePreferences(stored: unknown): Preferences {
  const parsed = preferencesBody.safeParse(stored);
  return parsed.success ? parsed.data : preferencesBody.parse({});
}

export const authService = {
  async login(ctx: RequestContext, input: LoginInput): Promise<IssuedSession & { userId: string }> {
    const user = await repo.findUserForLogin(input.email);
    const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? null);
    const actor = user
      ? { id: user.id, name: user.fullName, hospitalId: user.hospitalId, branchId: user.branchId }
      : { id: null, name: null, hospitalId: null, branchId: null };
    const failed = (reason: string) =>
      auditService.record(ctx, {
        action: 'login_failed',
        entity: 'user',
        entityId: user?.id ?? null,
        // A known account is identified by entityId; an unknown email is stored masked only.
        summary: `${reason} (${user ? user.email : maskEmail(input.email)})`,
        actor,
      });

    if (!user) {
      await failed('Unknown email');
      throw invalidCredentials();
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await failed('Account locked');
      const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000));
      throw accountLocked(minutes);
    }

    if (!passwordOk) {
      const counts = noteIpFailure(ctx.ip);
      const attempts = counts ? await repo.addFailedLogin(user.id) : 0;
      const lock = counts && env.LOGIN_MAX_FAILED_ATTEMPTS > 0 && attempts >= env.LOGIN_MAX_FAILED_ATTEMPTS;
      if (lock) await repo.updateUser(user.id, { failedLoginCount: 0, lockedUntil: new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) });
      await failed(lock ? 'Wrong password, account locked' : 'Wrong password');
      if (lock) throw accountLocked(env.LOGIN_LOCK_MINUTES);
      throw invalidCredentials();
    }

    if (!user.isActive) {
      await failed('Account deactivated');
      throw unauthorized('This account is deactivated. Ask an admin to reactivate it.', 'ACCOUNT_DISABLED');
    }

    const expiresAt = temporaryPasswordExpiresAt(user);
    if (expiresAt && expiresAt <= new Date()) {
      await failed('Temporary password expired');
      throw unauthorized(
        `Your temporary password expired after ${env.TEMPORARY_PASSWORD_TTL_HOURS} hours. Ask an admin to reset your password.`,
        'TEMPORARY_PASSWORD_EXPIRED',
      );
    }

    return prisma.$transaction(async (tx) => {
      await repo.updateUser(user.id, { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }, tx);
      const sessionExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_HOURS * 3_600_000);
      const session = await issueTokens(ctx, user.id, randomUUID(), sessionExpiresAt, tx);
      await auditService.record(ctx, { action: 'login', entity: 'user', entityId: user.id, summary: 'Logged in', actor }, tx);
      return { ...session, userId: user.id };
    });
  },

  // Swaps a refresh token for a new pair. The session's absolute end never moves.
  async refresh(ctx: RequestContext, refreshToken: string | undefined): Promise<IssuedSession> {
    if (!refreshToken) throw sessionExpired();
    const stored = await repo.findRefreshToken(hashToken(refreshToken));
    if (!stored || stored.expiresAt <= new Date()) throw sessionExpired();

    if (stored.revokedAt) {
      if (Date.now() - stored.revokedAt.getTime() > REFRESH_REUSE_GRACE_MS) {
        // An old token came back: assume it was stolen and end the whole session.
        await repo.revokeFamily(stored.familyId);
        forgetSessions();
        await auditService.record(ctx, {
          action: 'logout',
          entity: 'user',
          entityId: stored.userId,
          summary: 'Session ended: an old refresh token was reused',
          actor: { id: stored.userId, name: null, hospitalId: null, branchId: null },
        });
        throw sessionExpired();
      }
    }

    const user = await repo.findUserWithHash(stored.userId);
    if (!user || !user.isActive) {
      await repo.revokeFamily(stored.familyId);
      forgetSessions();
      throw sessionExpired();
    }

    // The web app logs out an idle screen itself; this catches the cases it cannot, such as a
    // closed laptop reopened hours later or a copied cookie. The last refresh was at most one
    // access-token lifetime before the user's last request.
    const { sessionIdleMinutes } = await settingsService.getHospitalSummary(user.hospitalId);
    const lastActive = stored.createdAt.getTime() + env.ACCESS_TOKEN_TTL_MINUTES * 60_000;
    if (Date.now() - lastActive > sessionIdleMinutes * 60_000) {
      await repo.revokeFamily(stored.familyId);
      forgetSessions();
      await auditService.record(ctx, {
        action: 'logout',
        entity: 'user',
        entityId: user.id,
        summary: `Session ended after more than ${sessionIdleMinutes} minutes idle`,
        actor: { id: user.id, name: user.fullName, hospitalId: user.hospitalId, branchId: user.branchId },
      });
      throw unauthorized('You were logged out after a period of inactivity.', 'SESSION_IDLE');
    }

    return prisma.$transaction(async (tx) => {
      if (!stored.revokedAt) await repo.revokeRefreshToken(stored.id, tx);
      return issueTokens(ctx, stored.userId, stored.familyId, stored.expiresAt, tx);
    });
  },

  async logout(ctx: RequestContext, refreshToken: string | undefined) {
    if (!refreshToken) return;
    const stored = await repo.findRefreshToken(hashToken(refreshToken));
    if (!stored) return;
    await repo.revokeFamily(stored.familyId);
    forgetSessions();
    const user = await repo.findUserWithHash(stored.userId);
    await auditService.record(ctx, {
      action: 'logout',
      entity: 'user',
      entityId: stored.userId,
      summary: 'Logged out',
      actor: { id: stored.userId, name: user?.fullName ?? null, hospitalId: user?.hospitalId ?? null, branchId: user?.branchId ?? null },
    });
  },

  // The logged-in user, their permissions and the hospital rules the web app needs.
  async me(ctx: AuthedContext): Promise<MeResponse> {
    const [found, hospital] = await Promise.all([
      repo.findMe(ctx.user.hospitalId, ctx.user.id),
      settingsService.getHospitalSummary(ctx.user.hospitalId),
    ]);
    if (!found) throw sessionExpired();
    const { preferences, ...user } = found;
    return {
      user,
      preferences: parsePreferences(preferences),
      permissions: [...ctx.user.permissions].sort(),
      hospital: { name: hospital.name, timezone: hospital.timezone, currency: hospital.currency, sessionIdleMinutes: hospital.sessionIdleMinutes },
    };
  },

  async getPreferences(ctx: AuthedContext): Promise<Preferences> {
    return parsePreferences(await repo.getPreferences(ctx.user.id));
  },

  async setPreferences(ctx: AuthedContext, input: Preferences): Promise<Preferences> {
    // Not audited: a display setting, no patient or hospital data.
    await repo.setPreferences(ctx.user.id, input);
    return input;
  },

  async changePassword(ctx: AuthedContext, input: ChangePasswordInput, refreshToken: string | undefined) {
    const user = await repo.findUserWithHash(ctx.user.id);
    if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw badRequest('Your current password is incorrect.', [{ path: 'currentPassword', message: 'Incorrect password' }]);
    }
    if (await verifyPassword(input.newPassword, user.passwordHash)) {
      throw badRequest('Choose a password different from your current one.', [{ path: 'newPassword', message: 'Same as current password' }]);
    }
    const current = refreshToken ? await repo.findRefreshToken(hashToken(refreshToken)) : null;
    await prisma.$transaction(async (tx) => {
      await repo.updateUser(
        user.id,
        { passwordHash: await hashPassword(input.newPassword), mustChangePassword: false, passwordChangedAt: new Date(), updatedBy: user.id },
        tx,
      );
      // Log out every other device; this one stays logged in.
      await repo.revokeAllForUser(user.id, current?.familyId ?? null, tx);
      await auditService.record(ctx, { action: 'password_change', entity: 'user', entityId: user.id, summary: 'Changed own password' }, tx);
    });
    forgetUser(user.id);
    forgetSessions();
  },

  // ---- The logged-in user's own sessions ----

  async mySessions(ctx: AuthedContext) {
    const sessions = await repo.listActiveSessions(ctx.user.id);
    return { data: sessions.map((s) => ({ ...s, current: s.id === ctx.sessionId })) };
  },

  async endMySession(ctx: AuthedContext, sessionId: string) {
    const ended = await repo.revokeSession(ctx.user.id, sessionId);
    if (!ended) throw new AppError(404, 'NOT_FOUND', 'Session not found.');
    forgetSessions();
    await auditService.record(ctx, { action: 'logout', entity: 'user', entityId: ctx.user.id, summary: 'Ended one of own sessions' });
  },

  // "Log out other devices": every session except the one making this request.
  async endMyOtherSessions(ctx: AuthedContext) {
    await repo.revokeAllForUser(ctx.user.id, ctx.sessionId, prisma);
    forgetSessions();
    await auditService.record(ctx, { action: 'logout', entity: 'user', entityId: ctx.user.id, summary: 'Logged out own other devices' });
  },
};
