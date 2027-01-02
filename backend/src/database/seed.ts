// Sets up a fresh database and keeps system data in sync. Safe to run again at any time:
// it creates what is missing and never overwrites what an admin has changed, except that
// the permission catalog and the Admin role always match the code.
//
//   npm run db:seed
import { DEFAULT_ROLES, PERMISSIONS, ALL_PERMISSIONS, REVOKED_FROM_DEFAULT_ROLES, ADDED_TO_DEFAULT_ROLES } from '../modules/auth/permissions.ts';
import { hashPassword, passwordPolicy } from '../modules/auth/passwords.ts';
import { ID_SEQUENCES } from '../modules/settings/id-formats.ts';
import { prisma } from './client.ts';

async function seedHospital() {
  const existing = await prisma.hospital.findFirst({ include: { branches: true } });
  if (existing) {
    const branch = existing.branches.find((b) => b.isDefault) ?? existing.branches[0];
    if (!branch) throw new Error('The hospital has no branch. Add one before seeding.');
    return { hospital: existing, branch };
  }
  // Placeholders until an admin fills in the real profile in Settings.
  const hospital = await prisma.hospital.create({
    data: {
      name: process.env.SEED_HOSPITAL_NAME ?? 'City Hospital',
      addressLine1: 'Update in Settings',
      city: 'Update in Settings',
      state: 'Update in Settings',
      postalCode: '000000',
      country: process.env.SEED_COUNTRY ?? 'IN',
      phone: '0000000000',
      timezone: process.env.SEED_TIMEZONE ?? 'Asia/Kolkata',
      currency: process.env.SEED_CURRENCY ?? 'INR',
    },
  });
  const branch = await prisma.branch.create({
    data: { hospitalId: hospital.id, code: 'MAIN', name: 'Main', isDefault: true },
  });
  console.log(`Created hospital "${hospital.name}" with branch MAIN`);
  return { hospital, branch };
}

// Returns the permissions that were not in the database before this run.
async function seedPermissions(): Promise<Set<string>> {
  const before = new Set((await prisma.permission.findMany({ select: { key: true } })).map((p) => p.key));
  for (const [key, { module, description }] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { key }, create: { key, module, description }, update: { module, description } });
  }
  const removed = await prisma.permission.findMany({ where: { key: { notIn: ALL_PERMISSIONS } }, select: { key: true } });
  if (removed.length > 0) {
    const keys = removed.map((p) => p.key);
    await prisma.rolePermission.deleteMany({ where: { permissionKey: { in: keys } } });
    await prisma.permission.deleteMany({ where: { key: { in: keys } } });
    console.log(`Removed permissions no longer in the catalog: ${keys.join(', ')}`);
  }
  const added = new Set(ALL_PERMISSIONS.filter((key) => !before.has(key)));
  if (added.size > 0 && before.size > 0) console.log(`New permissions: ${[...added].join(', ')}`);
  return added;
}

async function seedRoles(hospitalId: string, newPermissions: Set<string>) {
  for (const role of DEFAULT_ROLES) {
    const existing = await prisma.role.findUnique({ where: { hospitalId_key: { hospitalId, key: role.key } } });
    if (!existing) {
      await prisma.role.create({
        data: {
          hospitalId,
          key: role.key,
          name: role.name,
          description: role.description,
          isSystem: role.isSystem ?? false,
          permissions: { create: role.permissions.map((permissionKey) => ({ permissionKey })) },
        },
      });
      console.log(`Created role ${role.name}`);
    } else {
      // System roles always get every permission. Other roles get only permissions that are new
      // to the catalog and in their default bundle, so an admin's own edits are never undone.
      const added = ADDED_TO_DEFAULT_ROLES[role.key] ?? [];
      const grant = existing.isSystem ? role.permissions : role.permissions.filter((key) => newPermissions.has(key) || added.includes(key));
      const revoke = existing.isSystem ? [] : (REVOKED_FROM_DEFAULT_ROLES[role.key] ?? []);
      if (revoke.length > 0) {
        const removed = await prisma.rolePermission.deleteMany({ where: { roleId: existing.id, permissionKey: { in: [...revoke] } } });
        if (removed.count > 0) {
          // Bump the version so an open Roles page reloads before saving over the change.
          await prisma.role.update({ where: { id: existing.id }, data: { description: role.description, version: { increment: 1 } } });
          console.log(`Took ${removed.count} permission(s) off ${role.name}: no longer in its default bundle`);
        }
      }
      if (grant.length === 0) continue;
      const { count } = await prisma.rolePermission.createMany({
        data: grant.map((permissionKey) => ({ roleId: existing.id, permissionKey })),
        skipDuplicates: true,
      });
      if (count > 0) console.log(`Gave ${role.name} ${count} new permission(s)`);
    }
  }
}

async function seedIdSequences(hospitalId: string, branchId: string) {
  for (const [key, { label, prefix, resetRule, padding }] of Object.entries(ID_SEQUENCES)) {
    await prisma.idSequence.upsert({
      where: { branchId_key: { branchId, key } },
      create: { hospitalId, branchId, key, label, prefix, resetRule, padding },
      update: { label },
    });
  }
}

async function seedAdmin(hospitalId: string, branchId: string) {
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { hospitalId_key: { hospitalId, key: 'admin' } } });
  if ((await prisma.user.count({ where: { roles: { some: { roleId: adminRole.id } } } })) > 0) return;

  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('No Admin user exists yet. Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env and run the seed again.');
  }
  const check = passwordPolicy.safeParse(password);
  if (!check.success) throw new Error(`SEED_ADMIN_PASSWORD: ${check.error.issues[0]?.message}`);

  await prisma.user.create({
    data: {
      hospitalId,
      branchId,
      email,
      fullName: 'Administrator',
      roles: { create: [{ roleId: adminRole.id }] },
      passwordHash: await hashPassword(password),
      // The seed password sits in .env, so it must be replaced at first login.
      mustChangePassword: true,
    },
  });
  console.log(`Created Admin user ${email}. You will be asked to change the password at first login.`);
}

// STARTER LIST, REVIEWED BY A PHARMACIST BEFORE USE. A first draft of well-known drug pairs so the
// interaction check has something to show; it is not a complete or authoritative reference. The
// pharmacist edits it in Pharmacy > Interactions (add, change severity or message, switch off). Rows
// that already exist are never touched, so the pharmacist's edits survive a re-run.
const STARTER_INTERACTIONS: [string, string, 'MINOR' | 'MODERATE' | 'MAJOR' | 'CONTRAINDICATED', string][] = [
  ['aspirin', 'warfarin', 'MAJOR', 'Aspirin with warfarin raises the risk of serious bleeding.'],
  ['clopidogrel', 'omeprazole', 'MODERATE', 'Omeprazole can weaken the effect of clopidogrel.'],
  ['diclofenac', 'warfarin', 'MAJOR', 'An NSAID with warfarin raises the risk of bleeding.'],
  ['ibuprofen', 'warfarin', 'MAJOR', 'An NSAID with warfarin raises the risk of bleeding.'],
  ['aspirin', 'ibuprofen', 'MODERATE', 'Ibuprofen can blunt the heart-protective effect of aspirin, and both irritate the stomach.'],
  ['enalapril', 'spironolactone', 'MAJOR', 'An ACE inhibitor with spironolactone can raise potassium to a dangerous level.'],
  ['ramipril', 'spironolactone', 'MAJOR', 'An ACE inhibitor with spironolactone can raise potassium to a dangerous level.'],
  ['losartan', 'spironolactone', 'MAJOR', 'Losartan with spironolactone can raise potassium to a dangerous level.'],
  ['digoxin', 'furosemide', 'MODERATE', 'Furosemide can lower potassium, which makes digoxin toxicity more likely.'],
  ['amiodarone', 'digoxin', 'MAJOR', 'Amiodarone raises the digoxin level; the dose usually needs to be cut.'],
  ['sildenafil', 'isosorbide mononitrate', 'CONTRAINDICATED', 'Sildenafil with a nitrate can cause a sudden, severe fall in blood pressure.'],
  ['glyceryl trinitrate', 'sildenafil', 'CONTRAINDICATED', 'Sildenafil with a nitrate can cause a sudden, severe fall in blood pressure.'],
  ['ciprofloxacin', 'theophylline', 'MAJOR', 'Ciprofloxacin raises the theophylline level and can cause toxicity.'],
  ['ciprofloxacin', 'tizanidine', 'CONTRAINDICATED', 'Ciprofloxacin greatly raises the tizanidine level.'],
  ['clarithromycin', 'simvastatin', 'CONTRAINDICATED', 'Clarithromycin raises the simvastatin level and the risk of muscle damage.'],
  ['atorvastatin', 'clarithromycin', 'MAJOR', 'Clarithromycin raises the atorvastatin level and the risk of muscle damage.'],
  ['linezolid', 'sertraline', 'MAJOR', 'Linezolid with an SSRI can cause serotonin syndrome.'],
  ['sertraline', 'tramadol', 'MAJOR', 'An SSRI with tramadol raises the risk of serotonin syndrome and seizures.'],
  ['fluoxetine', 'tramadol', 'MAJOR', 'An SSRI with tramadol raises the risk of serotonin syndrome and seizures.'],
  ['alprazolam', 'tramadol', 'MAJOR', 'A benzodiazepine with an opioid can slow breathing dangerously.'],
  ['diazepam', 'morphine', 'MAJOR', 'A benzodiazepine with an opioid can slow breathing dangerously.'],
  ['methotrexate', 'trimethoprim', 'MAJOR', 'Trimethoprim with methotrexate can seriously lower blood counts.'],
  ['allopurinol', 'azathioprine', 'MAJOR', 'Allopurinol raises azathioprine levels; the dose must be reduced.'],
  ['lithium', 'ibuprofen', 'MAJOR', 'An NSAID raises the lithium level and can cause toxicity.'],
  ['lithium', 'enalapril', 'MODERATE', 'An ACE inhibitor can raise the lithium level.'],
  ['metformin', 'contrast media', 'MODERATE', 'Metformin may need to be paused around iodine contrast.'],
  ['potassium chloride', 'spironolactone', 'MAJOR', 'Both raise potassium; together the level can become dangerous.'],
  ['calcium carbonate', 'levothyroxine', 'MINOR', 'Calcium reduces levothyroxine absorption; give them four hours apart.'],
  ['ciprofloxacin', 'iron', 'MINOR', 'Iron reduces ciprofloxacin absorption; give them two hours apart.'],
  ['rifampicin', 'warfarin', 'MAJOR', 'Rifampicin weakens warfarin; the dose needs close monitoring.'],
  ['metronidazole', 'warfarin', 'MAJOR', 'Metronidazole raises the warfarin effect and the risk of bleeding.'],
  ['ketorolac', 'ibuprofen', 'CONTRAINDICATED', 'Two NSAIDs together add risk of bleeding and kidney injury without added benefit.'],
];

async function seedStarterInteractions(hospitalId: string, branchId: string) {
  let added = 0;
  for (const [a, b, severity, message] of STARTER_INTERACTIONS) {
    const [genericA, genericB] = a <= b ? [a, b] : [b, a];
    const made = await prisma.pharmacyInteraction.upsert({
      where: { branchId_genericA_genericB: { branchId, genericA, genericB } },
      create: { hospitalId, branchId, genericA, genericB, severity, message },
      update: {},
      select: { createdAt: true, updatedAt: true },
    });
    if (made.createdAt.getTime() === made.updatedAt.getTime()) added += 1;
  }
  if (added > 0) console.log(`Added ${added} starter drug interactions (a first draft: a pharmacist must review them in Pharmacy > Interactions)`);
}

// Maternity and paternity leave, only when the branch does not have them yet (an admin may have changed or renamed them).
async function seedLeaveTypes(hospitalId: string, branchId: string) {
  const starters = [
    { code: 'MAT', name: 'Maternity leave', yearlyQuota: 182, eligibleSex: 'FEMALE' as const },
    { code: 'PAT', name: 'Paternity leave', yearlyQuota: 15, eligibleSex: 'MALE' as const },
  ];
  for (const t of starters) {
    const made = await prisma.hrLeaveType.upsert({
      where: { branchId_code: { branchId, code: t.code } },
      create: { hospitalId, branchId, ...t, isPaid: true },
      update: {},
    });
    if (made.createdAt.getTime() > Date.now() - 5000) console.log(`Added leave type ${t.name}`);
  }
}

async function main() {
  const { hospital, branch } = await seedHospital();
  const newPermissions = await seedPermissions();
  await seedRoles(hospital.id, newPermissions);
  await seedIdSequences(hospital.id, branch.id);
  await seedAdmin(hospital.id, branch.id);
  await seedStarterInteractions(hospital.id, branch.id);
  await seedLeaveTypes(hospital.id, branch.id);
  console.log('Seed complete.');
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
