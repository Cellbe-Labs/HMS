import { auditService, diffChanges } from '../../audit/index.ts';
import { toPage } from '../../common/pagination.ts';
import { badRequest, businessRule, notFound } from '../../common/errors.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { assertVersion } from '../../common/optimistic-lock.ts';
import { prisma } from '../../database/client.ts';
import { assertCanGrant } from './access-guard.ts';
import { authRepository as repo } from './auth.repository.ts';
import { DEFAULT_ROLES, isPermission, PERMISSIONS } from './permissions.ts';
import { forgetAllUsers } from './session-cache.ts';

const toKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);

// The bundle a built-in role starts with, from code. Roles made in the app have none.
const defaultOf = (key: string) => DEFAULT_ROLES.find((r) => r.key === key);

export const rolesService = {
  async list(ctx: AuthedContext) {
    const roles = await repo.listRoles(ctx.user.hospitalId);
    return {
      data: roles.map(({ permissions, _count, ...role }) => ({
        ...role,
        permissions: permissions.map((p) => p.permissionKey),
        activeUserCount: _count.users,
      })),
    };
  },

  // The catalog comes from code, so the UI always shows exactly what the API enforces.
  listPermissions() {
    return {
      data: Object.entries(PERMISSIONS).map(([key, { module, description }]) => ({ key, module, description })),
    };
  },

  async updatePermissions(ctx: AuthedContext, roleId: string, permissions: string[], version: number, how = 'Changed permissions of') {
    const unknown = permissions.filter((key) => !isPermission(key));
    if (unknown.length > 0) throw badRequest('Unknown permissions.', { unknown });
    const wanted = [...new Set(permissions)].sort();

    const result = await prisma.$transaction(async (tx) => {
      const role = await repo.findRole(ctx.user.hospitalId, roleId, tx);
      if (!role) throw notFound('Role');
      if (role.isSystem) throw businessRule('SYSTEM_ROLE_LOCKED', `${role.name} always has every permission and cannot be edited.`);
      // Editing your own role could lock you out (or widen your own access); someone else must do it.
      if (ctx.user.roleIds.includes(role.id)) throw businessRule('OWN_ROLE_LOCKED', `You hold the ${role.name} role, so someone else has to change its permissions.`);
      assertVersion('role', role, version);

      const current = new Set(role.permissions.map((p) => p.permissionKey));
      const added = wanted.filter((key) => !current.has(key));
      const removed = [...current].filter((key) => !wanted.includes(key)).sort();
      assertCanGrant(ctx, added);
      if (added.length === 0 && removed.length === 0) return { ...role, permissions: wanted };

      await repo.replaceRolePermissions(role.id, wanted, ctx.user.id, tx, version);
      await auditService.record(
        ctx,
        {
          action: 'permissions_change',
          entity: 'role',
          entityId: role.id,
          summary: `${how} ${role.name}: ${added.length} added, ${removed.length} removed`,
          changes: { permissions: { from: [...current].sort(), to: wanted } },
        },
        tx,
      );
      return { ...role, version: role.version + 1, permissions: wanted };
    });
    forgetAllUsers();
    return result;
  },

  // A new role, empty or copied from another role (a copy never holds more than the editor has).
  async create(ctx: AuthedContext, input: { name: string; description: string | null; cloneFromId?: string }) {
    const key = toKey(input.name);
    if (!key) throw badRequest('Enter a role name with letters or numbers.');
    return prisma.$transaction(async (tx) => {
      if (await repo.roleKeyExists(ctx.user.hospitalId, key, tx)) throw businessRule('ROLE_EXISTS', 'A role with that name already exists.');
      let keys: string[] = [];
      if (input.cloneFromId) {
        const source = await repo.findRole(ctx.user.hospitalId, input.cloneFromId, tx);
        if (!source) throw notFound('Role');
        keys = source.isSystem ? Object.keys(PERMISSIONS) : source.permissions.map((p) => p.permissionKey);
        assertCanGrant(ctx, keys);
      }
      keys.sort();
      const role = await repo.createRole({ hospitalId: ctx.user.hospitalId, key, name: input.name, description: input.description, createdBy: ctx.user.id, updatedBy: ctx.user.id }, keys, tx);
      await auditService.record(
        ctx,
        { action: 'create', entity: 'role', entityId: role.id, summary: `Created role ${role.name} with ${keys.length} permissions`, changes: { name: { from: null, to: role.name } } },
        tx,
      );
      return { ...role, permissions: keys, activeUserCount: 0 };
    });
  },

  async rename(ctx: AuthedContext, roleId: string, input: { name: string; description: string | null; version: number }) {
    return prisma.$transaction(async (tx) => {
      const role = await repo.findRole(ctx.user.hospitalId, roleId, tx);
      if (!role) throw notFound('Role');
      if (role.isSystem) throw businessRule('SYSTEM_ROLE_LOCKED', `${role.name} cannot be edited.`);
      assertVersion('role', role, input.version);
      const updated = await repo.renameRole(role.id, { name: input.name, description: input.description, updatedBy: ctx.user.id }, input.version, tx);
      const changes = diffChanges(role, updated, ['name', 'description']);
      if (changes) await auditService.record(ctx, { action: 'update', entity: 'role', entityId: role.id, summary: `Changed the name or description of ${role.name}`, changes }, tx);
      return { ...updated, permissions: role.permissions.map((p) => p.permissionKey).sort(), activeUserCount: 0 };
    });
  },

  // Only a role no user holds. Built-in roles are kept so they can be reset.
  async remove(ctx: AuthedContext, roleId: string) {
    await prisma.$transaction(async (tx) => {
      const role = await repo.findRole(ctx.user.hospitalId, roleId, tx);
      if (!role) throw notFound('Role');
      if (role.isSystem || defaultOf(role.key)) throw businessRule('ROLE_BUILT_IN', `${role.name} is a built-in role and cannot be deleted.`);
      if ((await repo.countUsersWithRole(role.id, tx)) > 0) throw businessRule('ROLE_IN_USE', `${role.name} is still held by users. Move them to another role first.`);
      await repo.deleteRole(role.id, tx);
      await auditService.record(ctx, { action: 'delete', entity: 'role', entityId: role.id, summary: `Deleted role ${role.name}` }, tx);
    });
  },

  // What a built-in role starts with, so the screen can show the difference. Null for a role made here.
  async defaultBundle(ctx: AuthedContext, roleId: string) {
    const role = await repo.findRole(ctx.user.hospitalId, roleId);
    if (!role) throw notFound('Role');
    const bundle = defaultOf(role.key);
    return { permissions: bundle ? [...bundle.permissions].sort() : null };
  },

  // Puts a built-in role back to its default bundle, through the same checks and audit as an edit.
  async resetToDefault(ctx: AuthedContext, roleId: string, version: number) {
    const role = await repo.findRole(ctx.user.hospitalId, roleId);
    if (!role) throw notFound('Role');
    const bundle = defaultOf(role.key);
    if (!bundle) throw businessRule('NO_DEFAULT', `${role.name} was made here, so it has no default to go back to.`);
    return this.updatePermissions(ctx, roleId, [...bundle.permissions], version, 'Reset to default permissions of');
  },

  // Newest first, from the audit log: who changed the role and what.
  async history(ctx: AuthedContext, roleId: string, pageSize: number) {
    const role = await repo.findRole(ctx.user.hospitalId, roleId);
    if (!role) throw notFound('Role');
    const { rows, total } = await auditService.forEntity(ctx, 'role', roleId, pageSize);
    return toPage(
      rows.map((r) => ({ id: r.id, occurredAt: r.occurredAt, userName: r.userName, action: r.action, summary: r.summary, changes: r.changes })),
      total,
      { page: 1, pageSize },
    );
  },
};
