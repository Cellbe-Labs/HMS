import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../../config/env.ts';

const COST = 12;
export const MAX_PASSWORD_BYTES = 72;

// Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
// Computed on first use, asynchronously, so startup is not blocked by a ~250 ms hash.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hash('not-a-real-password', COST));

export const passwordPolicy = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  // bcrypt reads only the first 72 bytes; anything after would be silently ignored.
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES, 'Use a shorter password: at most 72 bytes (about 72 letters, fewer with accents or other scripts)')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), 'Use at least one letter and one number');

export function hashPassword(password: string) {
  return bcrypt.hash(password, COST);
}

export async function verifyPassword(password: string, hash: string | null) {
  return bcrypt.compare(password, hash ?? (await getDummyHash()));
}

// When a temporary password stops working, or null when the user has chosen their own.
// Accounts created before passwordChangedAt was set on creation fall back to createdAt.
export function temporaryPasswordExpiresAt(user: { mustChangePassword: boolean; passwordChangedAt: Date | null; createdAt: Date }) {
  if (!user.mustChangePassword) return null;
  const issued = user.passwordChangedAt ?? user.createdAt;
  return new Date(issued.getTime() + env.TEMPORARY_PASSWORD_TTL_HOURS * 3_600_000);
}
