import { canOpen, NAVIGATION, type NavItem } from "./navigation";

// What a permission opens in the menu, and which permissions need a second look before saving.
// Derived from NAVIGATION, so it never drifts from what the sidebar really shows.

export interface Screen {
  group: string;
  item: NavItem;
}

const SCREENS: Screen[] = NAVIGATION.flatMap((group) => group.items.map((item) => ({ group: group.label ?? "Home", item })));

// Menu screens that this one permission unlocks (screens open to everyone are left out).
export function screensUnlockedBy(permission: string): Screen[] {
  return SCREENS.filter((s) => s.item.permission === permission || s.item.anyPermission?.includes(permission));
}

export interface MenuGroup {
  group: string;
  items: NavItem[];
}

// The menu a role with exactly these permissions would see, grouped as in the sidebar.
export function menuFor(permissions: ReadonlySet<string>): MenuGroup[] {
  return NAVIGATION.map((group) => ({
    group: group.label ?? "Home",
    items: group.items.filter((item) => canOpen(item, permissions)),
  })).filter((g) => g.items.length > 0);
}

// Permissions that can move money, release results or widen access. Saving a role with one newly
// ticked asks for a second confirmation that names the risk.
export const DANGEROUS_PERMISSIONS: Readonly<Record<string, string>> = {
  "billing.discount.approve": "Can approve bills that carry a discount.",
  "billing.refunds.create": "Can pay money back to patients.",
  "billing.refunds.approve": "Can approve refunds that someone else asked for.",
  "billing.credit_notes.create": "Can reduce a final bill with a credit note.",
  "billing.bills.cancel": "Can cancel a final bill.",
  "pharmacy.discount.override": "Can give counter discounts above the set maximum.",
  "pharmacy.purchase_orders.approve": "Can approve purchase orders to suppliers.",
  "pharmacy.payments.manage": "Can record payments to suppliers.",
  "inventory.po.approve": "Can approve purchase orders to suppliers.",
  "users.create": "Can create staff logins.",
  "users.update": "Can change who holds which role.",
  "users.reset_password": "Can set another person's password.",
  "roles.update": "Can change what every role can do.",
  "audit.read": "Can read the audit log of who did what.",
  "lab.results.verify": "Can release lab results to doctors and patients.",
  "radiology.reports.verify": "Can release imaging reports.",
};

export const isDangerous = (permission: string) => Object.hasOwn(DANGEROUS_PERMISSIONS, permission);
