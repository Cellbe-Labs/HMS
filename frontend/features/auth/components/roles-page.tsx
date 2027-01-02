"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { Dialog } from "@/shared/components/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { toast } from "@/shared/lib/toast";
import { ContentSkeleton } from "@/shared/components/skeleton";
import { useMinimumLoading } from "@/shared/hooks/use-minimum-loading";
import { useSessionInfo } from "@/shared/lib/session-context";
import { DANGEROUS_PERMISSIONS, isDangerous, menuFor, screensUnlockedBy } from "@/shared/config/permission-access";
import { formatDateTime } from "@/shared/lib/format";
import { useCreateRole, useDeleteRole, useMe, usePermissionCatalog, useRenameRole, useResetRole, useRoleDefault, useRoleHistory, useRoles, useUpdateRolePermissions } from "../hooks/use-auth";
import type { PermissionInfo, Role } from "../types";

const MODULE_NAMES: Record<string, string> = {
  auth: "Users and roles",
  settings: "Settings and master data",
  audit: "Audit log",
  patients: "Patients",
  staff: "Staff",
  inventory: "Store and inventory",
  appointments: "Appointments",
  notifications: "Patient messages",
  frontdesk: "Front desk",
  portal: "Patient portal",
  opd: "OPD",
  billing: "Billing",
  lab: "Lab",
  radiology: "Radiology",
  bloodbank: "Blood bank",
  pharmacy: "Pharmacy",
  beds: "Wards and beds",
  ipd: "IPD (inpatients)",
  emergency: "Emergency",
  nursing: "Nursing",
  icu: "ICU",
  ot: "Operation theatre",
  cssd: "CSSD",
  reports: "Reports",
  emr: "Clinical record (EMR)",
  mis: "MIS dashboards",
  ai: "AI helpers",
  specialty: "Specialty clinics",
  accounts: "Accounts",
  insurance: "Insurance and TPA",
  diet: "Diet and kitchen",
  housekeeping: "Housekeeping",
  assets: "Equipment and assets",
  ambulance: "Ambulance",
  mortuary: "Mortuary",
  crm: "Patient relations (CRM)",
  quality: "Quality (NABH)",
  hr: "HR and payroll",
  sysadmin: "System admin",
};

// Roles that run the hospital; listed first, apart from the department roles.
const ADMIN_ROLES = new Set(["admin", "hospital_admin", "it_admin", "management"]);

const moduleName = (module: string) => MODULE_NAMES[module] ?? module;

function groupByModule(catalog: PermissionInfo[]) {
  const groups = new Map<string, PermissionInfo[]>();
  for (const permission of catalog) groups.set(permission.module, [...(groups.get(permission.module) ?? []), permission]);
  return [...groups.entries()];
}

// "Opens Pharmacy: Sales" text for a permission, from the menu.
function opensText(key: string) {
  const screens = screensUnlockedBy(key);
  return screens.length === 0 ? null : `Opens: ${screens.map((sc) => `${sc.group} > ${sc.item.label}`).join(", ")}`;
}

// The menu a role would show, grouped like the sidebar. Read-only.
function MenuPreview({ permissions }: { permissions: ReadonlySet<string> }) {
  const menu = menuFor(permissions);
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {menu.map((g) => (
        <li key={g.group}>
          <h4 className="text-label font-medium text-ink-muted">{g.group}</h4>
          <ul className="mt-1 flex flex-col gap-0.5">
            {g.items.map((item) => (
              <li key={item.href} className="text-body" title={item.description}>
                {item.label}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function sameSet(a: ReadonlySet<string>, b: readonly string[]) {
  return a.size === b.length && b.every((key) => a.has(key));
}

interface EditorProps {
  role: Role;
  roles: Role[];
  catalog: PermissionInfo[];
  canEdit: boolean;
  ownRole: boolean;
}

function RoleEditor({ role, roles, catalog, canEdit, ownRole }: EditorProps) {
  const update = useUpdateRolePermissions();
  const reset = useResetRole();
  const defaults = useRoleDefault(role.id);
  const [history, setHistory] = useState(false);
  const historyQuery = useRoleHistory(role.id, history);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [previewAs, setPreviewAs] = useState(false);
  const [selected, setSelected] = useState(() => new Set(role.permissions));
  const [search, setSearch] = useState("");
  const [onlyGranted, setOnlyGranted] = useState(false);
  const mine = useSessionInfo().permissions;
  const readOnly = role.isSystem || !canEdit || ownRole;
  // The API refuses to add a permission the editor does not have; removing is always allowed.
  const canAdd = (key: string) => mine.has(key) || role.permissions.includes(key);
  const lacking = !readOnly && catalog.some((p) => !canAdd(p.key));
  const dirty = !sameSet(selected, role.permissions);
  const added = [...selected].filter((key) => !role.permissions.includes(key)).length;
  const removed = role.permissions.filter((key) => !selected.has(key)).length;
  const granted = (key: string) => role.isSystem || selected.has(key);

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    return groupByModule(catalog)
      .map(([module, permissions]) => {
        const moduleHit = term !== "" && moduleName(module).toLowerCase().includes(term);
        const shown = permissions.filter(
          (p) =>
            (!term || moduleHit || p.description.toLowerCase().includes(term) || p.key.includes(term)) &&
            (!onlyGranted || role.isSystem || selected.has(p.key)),
        );
        return { module, permissions, shown };
      })
      .filter((g) => g.shown.length > 0);
  }, [catalog, search, onlyGranted, selected, role.isSystem]);

  const setMany = (keys: string[], on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (on && canAdd(key)) next.add(key);
        if (!on) next.delete(key);
      }
      return next;
    });

  const toggle = (key: string) => setMany([key], !selected.has(key));

  const copyFrom = (id: string) => {
    const source = roles.find((r) => r.id === id);
    if (!source) return;
    const keys = source.isSystem ? catalog.map((p) => p.key) : source.permissions;
    setSelected(new Set(keys.filter(canAdd)));
  };

  const riskyAdded = [...selected].filter((key) => !role.permissions.includes(key) && isDangerous(key));
  const defaultBundle = defaults.data ?? null;
  const differsFromDefault = defaultBundle !== null && !sameSet(new Set(role.permissions), defaultBundle);

  const doReset = () =>
    reset.mutate(
      { id: role.id, version: role.version },
      { onSuccess: () => { setConfirmReset(false); toast(`${role.name}: back to default permissions`); } },
    );

  const save = () =>
    update.mutate(
      { id: role.id, permissions: [...selected], version: role.version },
      { onSuccess: () => { setConfirmSave(false); toast(`${role.name}: permissions saved`); } },
    );

  const [openModules, setOpenModules] = useState<Set<string>>(() => new Set());
  const searching = search.trim() !== "" || onlyGranted;
  const isOpen = (module: string) => searching || openModules.has(module);
  const toggleOpen = (module: string) =>
    setOpenModules((current) => {
      const next = new Set(current);
      if (next.has(module)) next.delete(module);
      else next.add(module);
      return next;
    });
  const allOpen = groups.every((g) => openModules.has(g.module));

  return (
    <section aria-labelledby="role-title" className="flex min-w-0 flex-col rounded-md border border-border bg-surface">
      <header className="flex flex-col gap-3 border-b border-border p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="role-title" className="text-section-title">
            {role.name}
          </h2>
          <p className="text-label text-ink-muted">
            <span className="font-mono font-semibold text-ink">{role.isSystem ? catalog.length : selected.size}</span> of{" "}
            <span className="font-mono">{catalog.length}</span> permissions, held by <span className="font-mono font-semibold text-ink">{role.activeUserCount}</span>{" "}
            active {role.activeUserCount === 1 ? "user" : "users"}
          </p>
        </div>
        {role.description && <p className="max-w-[70ch] text-ink-muted">{role.description}</p>}
        <Meter on={role.isSystem ? catalog.length : selected.size} total={catalog.length} label={`${role.name} access`} />
        {role.isSystem && <Alert tone="info" title={`${role.name} always has every permission`}>This keeps at least one role that can manage the system.</Alert>}
        {ownRole && !role.isSystem && <Alert tone="info" title="This is your own role">Someone else, such as the System admin, has to change its permissions, so you cannot lock yourself out.</Alert>}
        {!canEdit && !role.isSystem && <Alert tone="info" title="View only">You can see this role but not change it.</Alert>}
        <details className="rounded-md border border-border bg-surface-sunken/50 p-3">
          <summary className="cursor-pointer text-label font-medium">What this role can open ({menuFor(role.isSystem ? new Set(catalog.map((p) => p.key)) : selected).reduce((n, g) => n + g.items.length, 0)} screens)</summary>
          <div className="mt-3">
            <MenuPreview permissions={role.isSystem ? new Set(catalog.map((p) => p.key)) : selected} />
          </div>
        </details>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPreviewAs(true)}>Preview as this role</Button>
          <Button size="sm" variant="ghost" aria-expanded={history} onClick={() => setHistory((v) => !v)}>{history ? "Hide history" : "History"}</Button>
          {!readOnly && defaultBundle !== null && (
            <Button size="sm" variant="ghost" disabled={!differsFromDefault || reset.isPending} onClick={() => setConfirmReset(true)}>Reset to default</Button>
          )}
        </div>
        {history && (
          <section aria-label="Role history" className="rounded-md border border-border p-3">
            {historyQuery.isPending ? (
              <ContentSkeleton />
            ) : historyQuery.data && historyQuery.data.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {historyQuery.data.map((h) => (
                  <li key={h.id} className="text-body">
                    <span className="font-medium">{h.userName ?? "Someone"}</span> <span className="text-ink-muted">{h.summary ?? h.action}</span>{" "}
                    <span className="font-mono text-caption text-ink-muted">{formatDateTime(h.occurredAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-muted">No changes recorded yet.</p>
            )}
          </section>
        )}
        {update.error && <Alert tone="critical" title="Not saved">{update.error instanceof ApiError ? update.error.message : "Try again."}</Alert>}
      </header>

      {canEdit && !role.isSystem && !ownRole && <RoleManage role={role} />}

      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface-sunken/50 px-4 py-3 sm:px-6">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Search permissions</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search, for example refunds or discharge" className="pl-9" />
        </label>
        <Checkbox id="only-granted" checked={onlyGranted} onChange={(e) => setOnlyGranted(e.target.checked)} label="Only what it has" />
        {!readOnly && (
          <div className="w-52">
            <label htmlFor="copy-from" className="sr-only">
              Start from another role
            </label>
            <Select id="copy-from" value="" onChange={(e) => copyFrom(e.target.value)}>
              <option value="">Start from another role</option>
              {roles
                .filter((r) => r.id !== role.id)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </Select>
          </div>
        )}
        {!searching && groups.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setOpenModules(allOpen ? new Set() : new Set(groups.map((g) => g.module)))}>
            {allOpen ? "Collapse all" : "Expand all"}
          </Button>
        )}
      </div>

      {lacking && <p className="px-4 pt-3 text-caption text-ink-muted sm:px-6">You can only give permissions you have yourself. Those are greyed out; you can still take them away.</p>}

      {groups.length === 0 && <p className="p-6 text-ink-muted">No permission matches. Try a shorter word.</p>}

      <ul className="flex flex-col">
        {groups.map(({ module, permissions, shown }) => {
          const on = permissions.filter((p) => granted(p.key)).length;
          const all = on === permissions.length;
          const addable = permissions.some((p) => canAdd(p.key));
          const changed = permissions.some((p) => selected.has(p.key) !== role.permissions.includes(p.key));
          const open = isOpen(module);
          const panelId = `perm-panel-${module}`;
          return (
            <li key={module} className="border-b border-border last:border-b-0">
              <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6 ${changed ? "border-l-[3px] border-l-primary pl-[13px] sm:pl-[21px]" : ""}`}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  disabled={searching}
                  onClick={() => toggleOpen(module)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
                >
                  <ChevronRight size={16} aria-hidden className={`shrink-0 text-ink-muted motion-safe:transition-transform ${open ? "rotate-90" : ""}`} />
                  <span className="truncate font-semibold">{moduleName(module)}</span>
                  {changed && <span className="text-caption font-medium text-primary">Changed</span>}
                </button>
                <div className="flex items-center gap-3">
                  <Meter on={on} total={permissions.length} label={`${moduleName(module)} access`} compact />
                  <span className={`w-24 text-label ${on === 0 ? "text-ink-muted" : all ? "font-medium text-success" : "text-ink"}`}>
                    {on === 0 ? "No access" : all ? "Full access" : (
                      <>
                        <span className="font-mono">{on}</span> of <span className="font-mono">{permissions.length}</span>
                      </>
                    )}
                  </span>
                  {!readOnly && (
                    <div className="flex">
                      <Button size="sm" variant="ghost" disabled={all || !addable} onClick={() => setMany(permissions.map((p) => p.key), true)} aria-label={`Give all ${moduleName(module)} permissions`}>
                        All
                      </Button>
                      <Button size="sm" variant="ghost" disabled={on === 0} onClick={() => setMany(permissions.map((p) => p.key), false)} aria-label={`Remove all ${moduleName(module)} permissions`}>
                        None
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              {open && (
                <fieldset id={panelId} className="grid gap-x-6 gap-y-3 px-4 pt-1 pb-4 sm:px-6 sm:pl-[52px] md:grid-cols-2">
                  <legend className="sr-only">{moduleName(module)} permissions</legend>
                  {shown.map((permission) => (
                    <Checkbox
                      key={permission.key}
                      id={`perm-${permission.key}`}
                      checked={granted(permission.key)}
                      disabled={readOnly || (!selected.has(permission.key) && !canAdd(permission.key))}
                      onChange={() => toggle(permission.key)}
                      label={permission.description}
                      description={[permission.key, opensText(permission.key), isDangerous(permission.key) ? `Sensitive: ${DANGEROUS_PERMISSIONS[permission.key]}` : null].filter(Boolean).join(" · ")}
                    />
                  ))}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>

      {!readOnly && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-b-md border-t border-border bg-surface px-4 py-3 sm:px-6">
          <span className="text-label text-ink-muted" aria-live="polite">
            {dirty ? (
              <>
                <span className="font-mono font-semibold text-ink">{added}</span> to give, <span className="font-mono font-semibold text-ink">{removed}</span> to take away
              </>
            ) : (
              "No unsaved changes"
            )}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" disabled={!dirty || update.isPending} onClick={() => setSelected(new Set(role.permissions))}>
              Undo changes
            </Button>
            <Button disabled={!dirty || update.isPending} onClick={() => (riskyAdded.length > 0 ? setConfirmSave(true) : save())}>
              {update.isPending ? "Saving…" : "Save permissions"}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog open={confirmSave} onClose={() => setConfirmSave(false)} title="Give sensitive permissions?" confirmLabel="Save permissions" tone="danger" pending={update.isPending} onConfirm={save}>
        <p>You are giving {role.name} access that can move money or widen access:</p>
        <ul className="mt-2 list-disc pl-5">
          {riskyAdded.map((key) => (
            <li key={key}>
              {catalog.find((p) => p.key === key)?.description ?? key}. {DANGEROUS_PERMISSIONS[key]}
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      <ConfirmDialog open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset to default?" confirmLabel="Reset permissions" tone="danger" pending={reset.isPending} error={reset.error instanceof ApiError ? reset.error.message : null} onConfirm={doReset}>
        {role.name} goes back to the permissions it started with. Your unsaved ticks are dropped. The change is recorded in the history.
      </ConfirmDialog>

      <Dialog open={previewAs} onClose={() => setPreviewAs(false)} title={`Preview: ${role.name}`} description="What someone with only this role sees in the menu. You stay logged in as yourself." footer={<Button variant="secondary" onClick={() => setPreviewAs(false)}>Close</Button>}>
        <MenuPreview permissions={role.isSystem ? new Set(catalog.map((p) => p.key)) : new Set(role.permissions)} />
      </Dialog>
    </section>
  );
}

// How much of a module (or the whole catalog) a role has: a short bar, with the count as text.
function Meter({ on, total, label, compact = false }: { on: number; total: number; label: string; compact?: boolean }) {
  const pct = total === 0 ? 0 : Math.round((on / total) * 100);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={on}
      aria-valuetext={`${on} of ${total}`}
      className={`overflow-hidden rounded-pill bg-surface-sunken ${compact ? "h-1.5 w-16" : "h-1.5 w-full"}`}
    >
      <div className={`h-full rounded-pill ${on === total && total > 0 ? "bg-success" : "bg-primary"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function NewRoleDialog({ open, onClose, roles, onCreated }: { open: boolean; onClose: () => void; roles: Role[]; onCreated: (id: string) => void }) {
  const create = useCreateRole();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [cloneFromId, setCloneFromId] = useState("");
  const submit = () =>
    create.mutate(
      { name, description: description || null, ...(cloneFromId ? { cloneFromId } : {}) },
      {
        onSuccess: (role) => {
          toast(`Role ${name} created`);
          setName("");
          setDescription("");
          setCloneFromId("");
          onCreated((role as Role).id);
          onClose();
        },
      },
    );
  return (
    <Dialog open={open} onClose={onClose} title="New role" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={name.trim().length < 2 || create.isPending} onClick={submit}>Create role</Button></>}>
      <div className="flex flex-col gap-3">
        {create.error && <Alert tone="critical" title="Not created">{create.error instanceof ApiError ? create.error.message : "Try again."}</Alert>}
        <Field label="Role name" htmlFor="new-role-name" required><Input id="new-role-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="What it is for" htmlFor="new-role-desc"><Textarea id="new-role-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Start from" htmlFor="new-role-clone" hint="Copies that role's permissions. You can only copy permissions you have.">
          <Select id="new-role-clone" value={cloneFromId} onChange={(e) => setCloneFromId(e.target.value)}>
            <option value="">Nothing (empty role)</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}

function RoleManage({ role }: { role: Role }) {
  const rename = useRenameRole();
  const del = useDeleteRole();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? "");
  const inUse = role.activeUserCount > 0;
  return (
    <div className="flex flex-wrap gap-2 px-4 pt-3 sm:px-6">
      <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>Rename</Button>
      <Button size="sm" variant="ghost" disabled={inUse} title={inUse ? "Move its users to another role first" : undefined} onClick={() => setDeleting(true)}>Delete role</Button>
      <Dialog open={renaming} onClose={() => setRenaming(false)} title="Rename role" footer={<><Button variant="secondary" onClick={() => setRenaming(false)}>Cancel</Button><Button disabled={name.trim().length < 2 || rename.isPending} onClick={() => rename.mutate({ id: role.id, name, description: description || null, version: role.version }, { onSuccess: () => { setRenaming(false); toast("Role renamed"); } })}>Save name</Button></>}>
        <div className="flex flex-col gap-3">
          {rename.error && <Alert tone="critical" title="Not saved">{rename.error instanceof ApiError ? rename.error.message : "Try again."}</Alert>}
          <Field label="Role name" htmlFor="rename-role-name"><Input id="rename-role-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="What it is for" htmlFor="rename-role-desc"><Textarea id="rename-role-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        </div>
      </Dialog>
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} title="Delete role?" confirmLabel="Delete role" tone="danger" pending={del.isPending} error={del.error instanceof ApiError ? del.error.message : null} onConfirm={() => del.mutate(role.id, { onSuccess: () => { setDeleting(false); toast("Role deleted"); } })}>
        {role.name} is removed. This is recorded in the audit log.
      </ConfirmDialog>
    </div>
  );
}

export function RolesPage() {
  const roles = useRoles();
  const catalog = usePermissionCatalog();
  const me = useMe();
  const showLoading = useMinimumLoading(roles.isPending || catalog.isPending);
  const canEdit = usePermission("roles.update");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newRole, setNewRole] = useState(false);
  const selected = useMemo(() => roles.data?.find((r) => r.id === selectedId) ?? roles.data?.[0], [roles.data, selectedId]);
  const ownRoleIds = useMemo(() => new Set(me.data?.user.roles.map((r) => r.id) ?? []), [me.data]);
  const total = catalog.data?.length ?? 0;

  return (
    <>
      <PageHeader title="Roles and permissions" description="Choose what each role can see and do. Changes reach logged-in users within a minute." actions={canEdit ? <Button onClick={() => setNewRole(true)}>New role</Button> : undefined} />
      {roles.data && <NewRoleDialog open={newRole} onClose={() => setNewRole(false)} roles={roles.data} onCreated={setSelectedId} />}
      {(roles.isError || catalog.isError) && <Alert tone="critical" title="Roles could not load">Refresh the page to try again.</Alert>}
      {showLoading || roles.isPending || catalog.isPending ? (
        <ContentSkeleton />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[272px_1fr]">
          <nav aria-label="Roles" className="flex flex-col self-start rounded-md border border-border bg-surface lg:sticky lg:top-4 lg:max-h-[calc(100vh-96px)] lg:overflow-y-auto">
            {[
              { title: "Running the hospital", list: roles.data?.filter((r) => ADMIN_ROLES.has(r.key)) ?? [] },
              { title: "Staff roles", list: roles.data?.filter((r) => !ADMIN_ROLES.has(r.key)) ?? [] },
            ]
              .filter((g) => g.list.length > 0)
              .map((group) => (
                <div key={group.title} className="flex flex-col gap-0.5 border-b border-border p-2 last:border-b-0">
                  <h3 className="px-3 pt-1 pb-1.5 text-label font-medium text-ink-muted">{group.title}</h3>
                  {group.list.map((role) => {
                    const count = role.isSystem ? total : role.permissions.length;
                    const current = role.id === selected?.id;
                    return (
                      <button
                        key={role.id}
                        type="button"
                        aria-current={current ? "true" : undefined}
                        onClick={() => setSelectedId(role.id)}
                        className={`flex flex-col gap-1.5 rounded-sm border-l-[3px] px-3 py-2 text-left ${current ? "border-l-primary bg-primary-soft" : "border-l-transparent hover:bg-surface-sunken"}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className={`truncate text-[14px] ${current ? "font-semibold text-primary" : "text-ink"}`}>{role.name}</span>
                          {role.isSystem ? (
                            <StatusPill tone="neutral">Locked</StatusPill>
                          ) : ownRoleIds.has(role.id) ? (
                            <span className="shrink-0 text-caption font-medium text-ink-muted">Your role</span>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-pill bg-surface-sunken">
                            <span className={`block h-full rounded-pill ${current ? "bg-primary" : "bg-border-strong"}`} style={{ width: `${total ? Math.round((count / total) * 100) : 0}%` }} />
                          </span>
                          <span className="shrink-0 font-mono text-caption text-ink-muted">{count}</span>
                          <span className="sr-only">permissions</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
          </nav>
          {/* key resets the checkboxes when switching roles or after a save */}
          {selected && catalog.data && roles.data && (
            <RoleEditor
              key={`${selected.id}:${selected.version}`}
              role={selected}
              roles={roles.data}
              catalog={catalog.data}
              canEdit={canEdit}
              ownRole={ownRoleIds.has(selected.id)}
            />
          )}
        </div>
      )}
    </>
  );
}
