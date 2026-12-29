import type { RequestHandler } from 'express';
import { ACCESS_COOKIE } from './cookies.ts';
import { isSessionActive, loadSessionUser } from './session-cache.ts';
import { verifyAccessToken } from './tokens.ts';

// Identifies the caller from a Bearer token (mobile, scripts) or the access cookie (web app).
// It never rejects: routes decide what they need through their access rule. A token without a
// session, or whose session was ended (logout, "log out everywhere", deactivation), identifies no one.
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7) : (req.cookies?.[ACCESS_COOKIE] as string | undefined);
  const claims = token ? verifyAccessToken(token) : null;
  if (claims) {
    // Independent lookups (both cached 30 s), so a cold cache costs one round trip, not two.
    const [active, user] = await Promise.all([isSessionActive(claims.sessionId), loadSessionUser(claims.userId)]);
    if (active) {
      req.ctx.user = user;
      req.ctx.sessionId = claims.sessionId;
    }
  }
  next();
};
