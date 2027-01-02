import { describe, expect, it } from 'vitest';
import { ADDED_TO_DEFAULT_ROLES, ALL_PERMISSIONS, DEFAULT_ROLES, REVOKED_FROM_DEFAULT_ROLES } from './permissions.ts';

const bundle = (key: string) => new Set(DEFAULT_ROLES.find((r) => r.key === key)!.permissions as readonly string[]);

describe('default role bundles', () => {
  it('only name permissions in the catalog', () => {
    for (const role of DEFAULT_ROLES) for (const p of role.permissions) expect(ALL_PERMISSIONS, `${role.key}: ${p}`).toContain(p);
    for (const map of [REVOKED_FROM_DEFAULT_ROLES, ADDED_TO_DEFAULT_ROLES]) for (const list of Object.values(map)) for (const p of list) expect(ALL_PERMISSIONS).toContain(p);
  });

  it('never revoke a permission the same role still has in its bundle', () => {
    for (const [role, revoked] of Object.entries(REVOKED_FROM_DEFAULT_ROLES)) {
      const has = bundle(role);
      for (const p of revoked) expect(has.has(p), `${role} bundle still lists revoked ${p}`).toBe(false);
    }
  });

  it('keeps clinical inpatient content away from reception, billing and insurance', () => {
    for (const role of ['front_desk', 'billing', 'insurance_desk', 'dietitian', 'management']) {
      expect(bundle(role).has('ipd.clinical.read'), role).toBe(false);
      expect(bundle(role).has('patients.vitals.read'), role).toBe(false);
    }
    for (const role of ['doctor', 'nurse']) expect(bundle(role).has('ipd.clinical.read'), role).toBe(true);
    expect(bundle('front_desk').has('ipd.list.read')).toBe(true);
    expect(bundle('front_desk').has('ipd.admit')).toBe(true);
  });

  it('gives reception order status only, and the list-only inpatient view', () => {
    const fd = bundle('front_desk');
    for (const p of ['lab.read', 'radiology.read', 'lab.orders.create', 'radiology.orders.create', 'ipd.read']) expect(fd.has(p), p).toBe(false);
    for (const p of ['lab.orders.status.read', 'radiology.orders.status.read', 'ipd.list.read']) expect(ADDED_TO_DEFAULT_ROLES.front_desk, p).toContain(p);
    for (const role of ['billing', 'insurance_desk', 'dietitian']) {
      expect(REVOKED_FROM_DEFAULT_ROLES[role], role).toContain('ipd.read');
      expect(ADDED_TO_DEFAULT_ROLES[role], role).toContain('ipd.list.read');
    }
    for (const role of ['doctor', 'nurse']) expect(bundle(role).has('ipd.read'), role).toBe(true);
  });

  it('keeps refund approval with the supervisor, apart from the cashier who asks', () => {
    expect(ADDED_TO_DEFAULT_ROLES.billing_supervisor).toContain('billing.refunds.approve');
    expect(bundle('billing').has('billing.refunds.approve')).toBe(false);
  });

  it('splits the two halves of each approval across roles', () => {
    const pair = (a: string, b: string) => DEFAULT_ROLES.filter((r) => r.key !== 'admin' && r.key !== 'hospital_admin' && bundle(r.key).has(a) && bundle(r.key).has(b)).map((r) => r.key);
    expect(pair('lab.results.enter', 'lab.results.verify')).toEqual([]);
    expect(pair('pharmacy.purchase_orders.manage', 'pharmacy.purchase_orders.approve')).toEqual([]);
    expect(pair('pharmacy.stock.count', 'pharmacy.stock.count.approve')).toEqual([]);
    expect(pair('billing.payments.record', 'billing.refunds.create')).toEqual(['billing_supervisor']);
    expect(bundle('lab').has('radiology.reports.write')).toBe(false);
  });

  it('has the supervisor roles the access review asked for', () => {
    for (const key of ['radiology', 'pharmacy_manager', 'lab_supervisor', 'billing_supervisor']) expect(DEFAULT_ROLES.some((r) => r.key === key), key).toBe(true);
  });
});
