// Scans a JSON response for keys that must never leave the API: tenant ids, audit columns,
// soft-delete markers and secrets. Used by the API tests on every response.

const FORBIDDEN = new Set(['hospitalId', 'branchId', 'createdBy', 'updatedBy', 'deletedAt', 'passwordHash']);
const FORBIDDEN_SUFFIX = /(Encrypted|Hash)$/;

// Known legitimate cases, matched on `METHOD /template` and key. Keep short, with a reason each.
export const ALLOWED_KEYS: { route: RegExp; key: string; why: string }[] = [
  { route: /^\S+ \/sysadmin\//, key: 'hospitalId', why: 'platform console spans hospitals' },
  { route: /^\S+ \/sysadmin\//, key: 'branchId', why: 'platform console spans branches' },
];

export function forbiddenKeys(value: unknown, route = ''): string[] {
  const found: string[] = [];
  const walk = (v: unknown, p: string) => {
    if (Array.isArray(v)) return v.forEach((item, i) => walk(item, `${p}[${i}]`));
    if (v === null || typeof v !== 'object') return;
    for (const [key, child] of Object.entries(v)) {
      const bad = FORBIDDEN.has(key) || FORBIDDEN_SUFFIX.test(key);
      if (bad && !ALLOWED_KEYS.some((a) => a.key === key && a.route.test(route))) found.push(`${p}.${key}`);
      walk(child, `${p}.${key}`);
    }
  };
  walk(value, '$');
  return found;
}

export function assertNoForbiddenKeys(method: string, template: string, body: unknown) {
  const bad = forbiddenKeys(body, `${method} ${template}`);
  if (bad.length > 0) throw new Error(`${method} ${template} leaks internal keys: ${bad.slice(0, 10).join(', ')}`);
}
