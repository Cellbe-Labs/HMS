// Lock or unlock a user account directly from the CLI.
//
// Usage:
//   npm run db:lock -- user@hospital.local [minutes]
//   npm run db:unlock -- user@hospital.local
//   npm run db:unlock -- all
import 'dotenv/config';
import { prisma } from './client.ts';

async function main() {
  const action = process.argv[2]?.toLowerCase();
  const target = process.argv[3]?.toLowerCase();
  const rawMinutes = process.argv[4];

  if ((action !== 'lock' && action !== 'unlock') || !target) {
    throw new Error('Usage: node src/database/account-lock.ts <lock|unlock> <email|all> [minutes]');
  }

  if (action === 'unlock' && target === 'all') {
    const res = await prisma.user.updateMany({
      where: { OR: [{ lockedUntil: { not: null } }, { failedLoginCount: { gt: 0 } }] },
      data: { lockedUntil: null, failedLoginCount: 0 },
    });
    console.log(`Unlocked ${res.count} account(s).`);
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: target }, select: { id: true, email: true, fullName: true } });
  if (!user) throw new Error(`No user found with email ${target}`);

  if (action === 'unlock') {
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: null, failedLoginCount: 0 } });
    console.log(`Unlocked ${user.fullName} (${user.email}).`);
    return;
  }

  const minutes = rawMinutes ? Number(rawMinutes) : 24 * 60;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60 * 24 * 30) {
    throw new Error('Minutes must be a whole number between 1 and 43200.');
  }
  const lockedUntil = new Date(Date.now() + minutes * 60_000);
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { lockedUntil, failedLoginCount: 0 } }),
    prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  console.log(`Locked ${user.fullName} (${user.email}) until ${lockedUntil.toISOString()}.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
