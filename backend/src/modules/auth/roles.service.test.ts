import { describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({
  auditService: { record: vi.fn(), forEntity: vi.fn() },
  diffChanges: (a: Record<string, unknown>, b: Record<string, unknown>, f: string[]) => {
    const c: Record<string, unknown> = {};
    for (const k of f) if (a[k] !== b[k]) c[k] = { from: a[k], to: b[k] };
    return Object.keys(c).length ? c : null;
  },
}));
vi.mock('./auth.repository.ts', () => ({
  authRepository: {
    findRole: vi.fn(),
    replaceRolePermissions: vi.fn(),
    roleKeyExists: vi.fn(),
    createRole: vi.fn(),
    countUsersWithRole: vi.fn(),
    deleteRole: vi.fn(),
    renameRole: vi.fn(),
  },
}));

const { rolesService } = await import('./roles.service.ts');
const { authRepository: repo } = await import('./auth.repository.ts');
const { auditService } = await import('../../audit/index.ts');

const ctx = makeCtx(['roles.update', 'users.read']);

describe('rolesService.updatePermissions', () => {
  it('rejects permissions that are not in the catalog', async () => {
    await expect(rolesService.updatePermissions(ctx, 'r1', ['users.read', 'made.up'], 1)).rejects.toMatchObject({
      status: 400,
      details: { unknown: ['made.up'] },
    });
  });

  it('never edits a system role', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r1', name: 'Admin', isSystem: true, permissions: [] } as never);
    await expect(rolesService.updatePermissions(ctx, 'r1', ['users.read'], 1)).rejects.toMatchObject({ code: 'SYSTEM_ROLE_LOCKED' });
  });

  it('never lets an editor change a role they hold', async () => {
    const own = ctx.user.roleIds[0]!;
    vi.mocked(repo.findRole).mockResolvedValue({ id: own, name: 'Hospital admin', isSystem: false, version: 1, permissions: [] } as never);
    await expect(rolesService.updatePermissions(ctx, own, [], 1)).rejects.toMatchObject({ code: 'OWN_ROLE_LOCKED' });
  });

  it('refuses to add a permission the editor does not have', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r1', name: 'Nurse', isSystem: false, version: 1, permissions: [{ permissionKey: 'settings.read' }] } as never);
    await expect(rolesService.updatePermissions(ctx, 'r1', ['settings.read', 'audit.read'], 1)).rejects.toMatchObject({
      status: 403,
      code: 'PRIVILEGE_ESCALATION',
      details: { missing: ['audit.read'] },
    });
    expect(auditService.record).toHaveBeenCalledWith(ctx, {
      action: 'privilege_escalation_attempt',
      entity: 'access',
      summary: 'Tried to give access they do not have: audit.read',
    });
  });

  it('lets the editor keep or remove permissions they do not have', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r1', name: 'Nurse', isSystem: false, version: 1, permissions: [{ permissionKey: 'settings.read' }] } as never);
    const role = await rolesService.updatePermissions(ctx, 'r1', ['settings.read'], 1);
    expect(role.permissions).toEqual(['settings.read']);
  });

  it('replaces the permissions and audits the change', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({
      id: 'r1',
      name: 'Nurse',
      isSystem: false,
      version: 1,
      permissions: [{ permissionKey: 'settings.read' }],
    } as never);

    const role = await rolesService.updatePermissions(ctx, 'r1', ['users.read', 'users.read'], 1);

    expect(role.permissions).toEqual(['users.read']);
    expect(repo.replaceRolePermissions).toHaveBeenCalledWith('r1', ['users.read'], ctx.user.id, expect.anything(), 1);
    expect(auditService.record).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ action: 'permissions_change', changes: { permissions: { from: ['settings.read'], to: ['users.read'] } } }),
      expect.anything(),
    );
  });
});

describe('rolesService roles lifecycle', () => {
  it('creates a role and audits it', async () => {
    vi.mocked(repo.roleKeyExists).mockResolvedValue(false);
    vi.mocked(repo.createRole).mockResolvedValue({ id: 'n1', name: 'Ward clerk', version: 1 } as never);
    const role = await rolesService.create(ctx, { name: 'Ward clerk', description: null });
    expect(repo.createRole).toHaveBeenCalledWith(expect.objectContaining({ key: 'ward_clerk' }), [], expect.anything());
    expect(role.permissions).toEqual([]);
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: 'create', entity: 'role' }), expect.anything());
  });

  it('refuses a duplicate name', async () => {
    vi.mocked(repo.roleKeyExists).mockResolvedValue(true);
    await expect(rolesService.create(ctx, { name: 'Nurse', description: null })).rejects.toMatchObject({ code: 'ROLE_EXISTS' });
  });

  it('refuses to clone permissions the editor lacks', async () => {
    vi.mocked(repo.roleKeyExists).mockResolvedValue(false);
    vi.mocked(repo.findRole).mockResolvedValue({ id: 's', isSystem: false, permissions: [{ permissionKey: 'audit.read' }] } as never);
    await expect(rolesService.create(ctx, { name: 'Copy', description: null, cloneFromId: 's' })).rejects.toMatchObject({ code: 'PRIVILEGE_ESCALATION' });
  });

  it('will not delete a role users hold, or a built-in one', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', key: 'custom', name: 'Custom', isSystem: false, permissions: [] } as never);
    vi.mocked(repo.countUsersWithRole).mockResolvedValue(2);
    await expect(rolesService.remove(ctx, 'r')).rejects.toMatchObject({ code: 'ROLE_IN_USE' });
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', key: 'nurse', name: 'Nurse', isSystem: false, permissions: [] } as never);
    await expect(rolesService.remove(ctx, 'r')).rejects.toMatchObject({ code: 'ROLE_BUILT_IN' });
  });

  it('deletes an unused custom role and audits it', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', key: 'custom', name: 'Custom', isSystem: false, permissions: [] } as never);
    vi.mocked(repo.countUsersWithRole).mockResolvedValue(0);
    await rolesService.remove(ctx, 'r');
    expect(repo.deleteRole).toHaveBeenCalledWith('r', expect.anything());
    expect(auditService.record).toHaveBeenCalledWith(ctx, expect.objectContaining({ action: 'delete', entity: 'role' }), expect.anything());
  });

  it('returns the default bundle of a built-in role, null for a custom one', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', key: 'nurse', permissions: [] } as never);
    expect((await rolesService.defaultBundle(ctx, 'r')).permissions).toContain('patients.read');
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', key: 'custom', permissions: [] } as never);
    expect((await rolesService.defaultBundle(ctx, 'r')).permissions).toBeNull();
  });

  it('refuses to reset a custom role', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', key: 'custom', name: 'Custom', permissions: [] } as never);
    await expect(rolesService.resetToDefault(ctx, 'r', 1)).rejects.toMatchObject({ code: 'NO_DEFAULT' });
  });

  it('lists the role history from the audit log', async () => {
    vi.mocked(repo.findRole).mockResolvedValue({ id: 'r', permissions: [] } as never);
    vi.mocked(auditService.forEntity).mockResolvedValue({ rows: [{ id: 'a', occurredAt: new Date(), userName: 'Asha', action: 'permissions_change', summary: 's', changes: null, ip: 'x' }], total: 1 } as never);
    const page = await rolesService.history(ctx, 'r', 20);
    expect(page.data[0]).not.toHaveProperty('ip');
    expect(page.meta.total).toBe(1);
  });
});
