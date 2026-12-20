// One-off: wards set up before floors were records carry a free-text floor ("2nd Floor"). This
// makes one floor record per distinct name in each branch and moves the wards onto it. Safe to run
// again (a ward already on a floor is left alone). The beds service also does this lazily when
// floors or wards are read.
//
//   node src/database/backfill-bed-floors.ts
import { bedsService } from '../modules/beds/index.ts';
import { prisma } from './client.ts';

async function main() {
  const branches = await prisma.bedsWard.findMany({
    where: { floorId: null, floor: { not: null } },
    distinct: ['branchId'],
    select: { hospitalId: true, branchId: true },
  });
  let moved = 0;
  for (const b of branches) moved += await bedsService.backfillTextFloors(b, null);
  console.log(`Moved ${moved} ward(s) in ${branches.length} branch(es) onto floor records.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
