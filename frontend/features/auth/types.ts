// Response types for the auth endpoints. Written to match backend/openapi.yaml.

export interface RoleRef {
  id: string;
  key: string;
  name: string;
}

export const roleNames = (roles: { name: string }[]) => roles.map((r) => r.name).join(", ");

export interface User {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  email: string;
  fullName: string;
  phone: string | null;
  // One or more roles; permissions are the union of all of them.
  roles: (RoleRef & { isSystem: boolean })[];
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  failedLoginCount: number;
  passwordChangedAt: string | null;
  // When the temporary password stops working; null once the user has chosen their own.
  temporaryPasswordExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// One row of the users list; the full User comes from GET /users/{id}.
export interface UserSummary {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  roles: RoleRef[];
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  temporaryPasswordExpiresAt: string | null;
}

export interface MeResponse {
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    lastLoginAt: string | null;
    passwordChangedAt: string | null;
    mustChangePassword: boolean;
    roles: RoleRef[];
  };
  permissions: string[];
  hospital: {
    name: string;
    timezone: string;
    currency: string;
    sessionIdleMinutes: number;
  };
  preferences: Preferences;
}

export type TextSize = "small" | "normal" | "large";
export type Language = "en" | "hi";

// A person's own settings (GET/PUT /auth/me/preferences). startPage is a path, or null for Home.
export interface Preferences {
  startPage: string | null;
  textSize: TextSize;
  language: Language;
}

export interface Role {
  id: string;
  // Goes up on every save; edits send it back (409 STALE_RECORD if someone saved first).
  version: number;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  activeUserCount: number;
}

export interface RoleHistoryEntry {
  id: string;
  occurredAt: string;
  userName: string | null;
  action: string;
  summary: string | null;
  changes: Record<string, unknown> | null;
}

export interface PermissionInfo {
  key: string;
  module: string;
  description: string;
}

export const USER_STATUSES = ["active", "locked", "password_pending", "never_logged_in", "deactivated"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface UsersQuery {
  page: number;
  pageSize: number;
  search?: string;
  roleId?: string;
  isActive?: boolean;
  status?: UserStatus;
  // API sort: "fullName", "email", "lastLoginAt", each with a leading - for descending.
  sort?: string;
}

// One login on one device (a refresh token family).
export interface Session {
  id: string;
  startedAt: string;
  lastActiveAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

// Present only when the API generated the temporary password; it is shown once.
export type WithTemporaryPassword<T> = T & { temporaryPassword?: string };
