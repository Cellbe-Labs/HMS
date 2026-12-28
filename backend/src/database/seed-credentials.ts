// Seeds the standard hospital login accounts (Administrator + 12 staff role accounts)
// and links each staff user to their StaffMember profile.
//
// One-run-only by default: existing accounts are never overwritten (their current password,
// lock status and active flag stay untouched). Pass --reset to overwrite passwords and unlock.
//
// Usage:
//   SEED_STAFF_PASSWORD=... npm run db:seed-credentials
//   node src/database/seed-credentials.ts <staffPassword> [--reset]
import 'dotenv/config';
import { hashPassword, passwordPolicy } from '../modules/auth/passwords.ts';
import type { StaffType } from './generated/enums.ts';
import { prisma } from './client.ts';

interface CredentialSeed {
  fullName: string;
  email: string;
  roleKey: string;
  staff?: {
    staffCode: string;
    staffType: StaffType;
    designation: string;
    departmentCode: string;
    specialty?: string;
    qualifications?: string;
    registrationNumber?: string;
    phone: string;
  };
}

const STAFF_CREDENTIALS: CredentialSeed[] = [
  {
    fullName: 'Dr. Rajesh Sharma',
    email: 'rajesh.sharma@sanjeevanihospital.in',
    roleKey: 'doctor',
    staff: {
      staffCode: 'DOC001',
      staffType: 'DOCTOR',
      designation: 'Senior Consultant',
      departmentCode: 'GMED',
      specialty: 'Internal Medicine',
      qualifications: 'MBBS, MD (Medicine)',
      registrationNumber: 'RMC-24587',
      phone: '9829011001',
    },
  },
  {
    fullName: 'Sister Mary Joseph',
    email: 'mary.joseph@sanjeevanihospital.in',
    roleKey: 'nurse',
    staff: {
      staffCode: 'NUR001',
      staffType: 'NURSE',
      designation: 'Nursing Superintendent',
      departmentCode: 'ADMN',
      qualifications: 'MSc Nursing',
      registrationNumber: 'RNC-112233',
      phone: '9829012001',
    },
  },
  {
    fullName: 'Mohit Saxena',
    email: 'mohit.saxena@sanjeevanihospital.in',
    roleKey: 'pharmacist',
    staff: {
      staffCode: 'PHA001',
      staffType: 'PHARMACIST',
      designation: 'Chief Pharmacist',
      departmentCode: 'PHAR',
      qualifications: 'B.Pharm',
      registrationNumber: 'RPC-55231',
      phone: '9829013001',
    },
  },
  {
    fullName: 'Ankit Soni',
    email: 'ankit.soni@sanjeevanihospital.in',
    roleKey: 'lab',
    staff: {
      staffCode: 'TEC001',
      staffType: 'TECHNICIAN',
      designation: 'Senior Lab Technician',
      departmentCode: 'PATH',
      qualifications: 'DMLT',
      phone: '9829014001',
    },
  },
  {
    fullName: 'Priyanka Sharma',
    email: 'priyanka.sharma@sanjeevanihospital.in',
    roleKey: 'front_desk',
    staff: {
      staffCode: 'ADM001',
      staffType: 'ADMINISTRATIVE',
      designation: 'Front Office Executive',
      departmentCode: 'FRNT',
      qualifications: 'BBA',
      phone: '9829015001',
    },
  },
  {
    fullName: 'Rahul Agarwal',
    email: 'rahul.agarwal@sanjeevanihospital.in',
    roleKey: 'billing',
    staff: {
      staffCode: 'ADM002',
      staffType: 'ADMINISTRATIVE',
      designation: 'Billing Executive',
      departmentCode: 'BILL',
      qualifications: 'B.Com',
      phone: '9829015002',
    },
  },
  {
    fullName: 'Kamal Jain',
    email: 'kamal.jain@sanjeevanihospital.in',
    roleKey: 'accountant',
    staff: {
      staffCode: 'ADM003',
      staffType: 'ADMINISTRATIVE',
      designation: 'Accounts Manager',
      departmentCode: 'BILL',
      qualifications: 'CA Inter, M.Com',
      phone: '9829015003',
    },
  },
  {
    fullName: 'Shweta Goyal',
    email: 'shweta.goyal@sanjeevanihospital.in',
    roleKey: 'insurance_desk',
    staff: {
      staffCode: 'ADM004',
      staffType: 'ADMINISTRATIVE',
      designation: 'TPA Coordinator',
      departmentCode: 'TPA',
      qualifications: 'MBA (Hospital Administration)',
      phone: '9829015004',
    },
  },
  {
    fullName: 'Nitin Bhardwaj',
    email: 'nitin.bhardwaj@sanjeevanihospital.in',
    roleKey: 'hospital_admin',
    staff: {
      staffCode: 'ADM005',
      staffType: 'ADMINISTRATIVE',
      designation: 'Medical Superintendent',
      departmentCode: 'ADMN',
      qualifications: 'MBBS, MHA',
      phone: '9829015005',
    },
  },
  {
    fullName: 'Divya Rathi',
    email: 'divya.rathi@sanjeevanihospital.in',
    roleKey: 'hr',
    staff: {
      staffCode: 'ADM006',
      staffType: 'ADMINISTRATIVE',
      designation: 'HR Manager',
      departmentCode: 'HR',
      qualifications: 'MBA (HR)',
      phone: '9829015006',
    },
  },
  {
    fullName: 'Komal Mittal',
    email: 'komal.mittal@sanjeevanihospital.in',
    roleKey: 'dietitian',
    staff: {
      staffCode: 'OTH001',
      staffType: 'OTHER',
      designation: 'Chief Dietitian',
      departmentCode: 'DIET',
      qualifications: 'MSc Food and Nutrition',
      phone: '9829016001',
    },
  },
  {
    fullName: 'Ramesh Gurjar',
    email: 'ramesh.gurjar@sanjeevanihospital.in',
    roleKey: 'store',
    staff: {
      staffCode: 'OTH002',
      staffType: 'OTHER',
      designation: 'Store In-charge',
      departmentCode: 'ADMN',
      qualifications: 'B.Com',
      phone: '9829016002',
    },
  },
];

async function seedCredential(
  hospitalId: string,
  branchId: string,
  roleId: string,
  departmentsByCode: Map<string, string>,
  entry: CredentialSeed,
  passwordHash: string,
  reset: boolean,
) {
  const email = entry.email.toLowerCase();
  const phone = entry.staff?.phone ?? null;

  const outcome = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email } });
    if (existing && !reset) {
      return 'skipped' as const;
    }

    const saved = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: {
            fullName: entry.fullName,
            phone: phone ?? existing.phone,
            passwordHash,
            isActive: true,
            mustChangePassword: false,
            passwordChangedAt: new Date(),
            failedLoginCount: 0,
            lockedUntil: null,
            version: { increment: 1 },
          },
        })
      : await tx.user.create({
          data: {
            hospitalId,
            branchId,
            email,
            fullName: entry.fullName,
            phone,
            passwordHash,
            isActive: true,
            mustChangePassword: false,
            passwordChangedAt: new Date(),
          },
        });

    await tx.userRole.createMany({
      data: [{ userId: saved.id, roleId }],
      skipDuplicates: true,
    });

    if (entry.staff) {
      const s = entry.staff;
      const departmentId = departmentsByCode.get(s.departmentCode) ?? null;
      const byCode = await tx.staffMember.findFirst({ where: { hospitalId, staffCode: s.staffCode } });
      const byEmail = byCode ?? (await tx.staffMember.findFirst({ where: { hospitalId, email } }));
      if (byEmail) {
        await tx.staffMember.update({
          where: { id: byEmail.id },
          data: {
            userId: saved.id,
            email,
            fullName: entry.fullName,
            isActive: true,
            version: { increment: 1 },
          },
        });
      } else {
        await tx.staffMember.create({
          data: {
            hospitalId,
            branchId,
            staffCode: s.staffCode,
            fullName: entry.fullName,
            staffType: s.staffType,
            designation: s.designation,
            departmentId,
            specialty: s.specialty ?? null,
            qualifications: s.qualifications ?? null,
            registrationNumber: s.registrationNumber ?? null,
            phone: s.phone,
            email,
            userId: saved.id,
            joinedOn: new Date('2026-12-01T00:00:00Z'),
          },
        });
      }
    }

    return existing ? ('reset' as const) : ('created' as const);
  });

  if (outcome === 'created') console.log(`Created ${email} (${entry.roleKey})`);
  else if (outcome === 'reset') console.log(`Reset ${email} (${entry.roleKey})`);
  else console.log(`Skipped ${email} (already exists)`);
  return outcome;
}

async function main() {
  const args = process.argv.slice(2);
  const reset = args.includes('--reset');
  const positionalPassword = args.find((a) => !a.startsWith('--'));

  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@hospita.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const staffPassword = process.env.SEED_STAFF_PASSWORD ?? positionalPassword;

  const entries: { entry: CredentialSeed; kind: 'admin' | 'staff' }[] = [
    { entry: { fullName: 'Administrator', email: adminEmail, roleKey: 'admin' }, kind: 'admin' },
    ...STAFF_CREDENTIALS.map((entry) => ({ entry, kind: 'staff' as const })),
  ];

  const existingEmails = new Set(
    (
      await prisma.user.findMany({
        where: { email: { in: entries.map((e) => e.entry.email.toLowerCase()) } },
        select: { email: true },
      })
    ).map((u) => u.email.toLowerCase()),
  );

  const needed = reset ? entries : entries.filter((e) => !existingEmails.has(e.entry.email.toLowerCase()));
  if (needed.length === 0) {
    console.log(`All ${entries.length} credential(s) already exist. Nothing changed (pass --reset to overwrite).`);
    return;
  }

  const needsAdminPw = needed.some((e) => e.kind === 'admin');
  const needsStaffPw = needed.some((e) => e.kind === 'staff');

  if (needsAdminPw && !adminPassword) {
    throw new Error('Set SEED_ADMIN_PASSWORD in backend/.env before running db:seed-credentials.');
  }
  if (needsStaffPw && !staffPassword) {
    throw new Error('Pass the staff password via SEED_STAFF_PASSWORD env var or as a CLI argument.');
  }

  if (needsAdminPw && adminPassword) {
    const check = passwordPolicy.safeParse(adminPassword);
    if (!check.success) throw new Error(`SEED_ADMIN_PASSWORD: ${check.error.issues[0]?.message}`);
  }
  if (needsStaffPw && staffPassword) {
    const check = passwordPolicy.safeParse(staffPassword);
    if (!check.success) throw new Error(`SEED_STAFF_PASSWORD: ${check.error.issues[0]?.message}`);
  }

  const hospital = await prisma.hospital.findFirst({ include: { branches: true } });
  if (!hospital) throw new Error('No hospital found. Run "npm run db:seed" first.');
  const branch = hospital.branches.find((b) => b.isDefault) ?? hospital.branches[0];
  if (!branch) throw new Error('No branch found. Run "npm run db:seed" first.');

  const roles = await prisma.role.findMany({ where: { hospitalId: hospital.id }, select: { id: true, key: true } });
  const roleByKey = new Map(roles.map((r) => [r.key, r.id]));
  const departments = await prisma.department.findMany({ where: { hospitalId: hospital.id, branchId: branch.id }, select: { id: true, code: true } });
  const departmentsByCode = new Map(departments.map((d) => [d.code, d.id]));

  const [adminHash, staffHash] = await Promise.all([
    needsAdminPw && adminPassword ? hashPassword(adminPassword) : Promise.resolve(''),
    needsStaffPw && staffPassword ? hashPassword(staffPassword) : Promise.resolve(''),
  ]);

  let created = 0;
  let resetCount = 0;
  let skipped = 0;
  for (const { entry, kind } of entries) {
    if (!reset && existingEmails.has(entry.email.toLowerCase())) {
      skipped += 1;
      console.log(`Skipped ${entry.email.toLowerCase()} (already exists)`);
      continue;
    }
    const roleId = roleByKey.get(entry.roleKey);
    if (!roleId) throw new Error(`Missing role "${entry.roleKey}". Run "npm run db:seed" or "npm run db:reset-roles" first.`);
    const hash = kind === 'admin' ? adminHash : staffHash;
    const result = await seedCredential(hospital.id, branch.id, roleId, departmentsByCode, entry, hash, reset);
    if (result === 'created') created += 1;
    else if (result === 'reset') resetCount += 1;
    else skipped += 1;
  }

  console.log(`Done. Created ${created}, reset ${resetCount}, skipped ${skipped}.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
