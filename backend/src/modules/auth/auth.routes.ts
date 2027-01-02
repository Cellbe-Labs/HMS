import { limiter } from '../../common/rate-limit.ts';
import { createRouter } from '../../common/router.ts';
import { authController as c } from './auth.controller.ts';

const r = createRouter();

// Per-IP limit on top of the per-account lockout, against password guessing across many accounts.
const loginLimiter = limiter({
  windowMs: 15 * 60_000,
  limit: 30,
  message: 'Too many login attempts from this device. Wait 15 minutes and try again.',
});

// Per IP: the web app refreshes about once every access-token lifetime, so 60 a minute is
// far above normal use and stops token guessing and log flooding.
const sessionLimiter = limiter({ windowMs: 60_000, limit: 60, message: 'Too many requests from this device. Wait a minute and try again.' });

r.post('/auth/login', 'public', loginLimiter, c.login);
r.post('/auth/refresh', 'public', sessionLimiter, c.refresh);
r.post('/auth/logout', 'public', sessionLimiter, c.logout);
r.get('/auth/me', 'session', c.me);
r.get('/auth/me/preferences', 'authenticated', c.getPreferences);
r.put('/auth/me/preferences', 'authenticated', c.setPreferences);
r.post('/auth/change-password', 'session', c.changePassword);
r.get('/auth/sessions', 'authenticated', c.mySessions);
r.post('/auth/sessions/end-others', 'authenticated', c.endMyOtherSessions);
r.delete('/auth/sessions/:sessionId', 'authenticated', c.endMySession);

r.get('/users', { permission: 'users.read' }, c.listUsers);
r.post('/users', { permission: 'users.create' }, c.createUser);
r.get('/users/:id', { permission: 'users.read' }, c.getUser);
// Activation changes also need users.deactivate; the service checks that.
r.patch('/users/:id', { anyPermission: ['users.update', 'users.deactivate'] }, c.updateUser);
r.post('/users/:id/reset-password', { permission: 'users.reset_password' }, c.resetPassword);
r.post('/users/:id/lock', { permission: 'users.update' }, c.lockUser);
r.post('/users/:id/unlock', { permission: 'users.update' }, c.unlockUser);
r.get('/users/:id/sessions', { permission: 'users.sessions.manage' }, c.listUserSessions);
r.post('/users/:id/sessions/end-all', { permission: 'users.sessions.manage' }, c.endAllUserSessions);
r.delete('/users/:id/sessions/:sessionId', { permission: 'users.sessions.manage' }, c.endUserSession);

r.get('/roles', { permission: 'roles.read' }, c.listRoles);
r.get('/permissions', { permission: 'roles.read' }, c.listPermissions);
r.post('/roles', { permission: 'roles.update' }, c.createRole);
r.patch('/roles/:id', { permission: 'roles.update' }, c.renameRole);
r.delete('/roles/:id', { permission: 'roles.update' }, c.deleteRole);
r.get('/roles/:id/default', { permission: 'roles.read' }, c.roleDefault);
r.post('/roles/:id/reset', { permission: 'roles.update' }, c.resetRole);
// Who changed the role and when, from the audit log.
r.get('/roles/:id/history', { permission: 'roles.read' }, c.roleHistory);
r.put('/roles/:id/permissions', { permission: 'roles.update' }, c.updateRolePermissions);

export const authRoutes = r.router;
