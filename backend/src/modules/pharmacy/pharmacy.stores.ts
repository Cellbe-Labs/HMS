import { z } from 'zod';
import { businessRule } from '../../common/errors.ts';
import type { Db } from '../../database/client.ts';
import { prisma } from '../../database/client.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { stockControlRepository as sc } from './pharmacy.stockcontrol.repository.ts';

// Which store a sale, dispense or list means. Left out: no store is chosen and behaviour is as it
// always was (stock from any of the branch's batches). 'main' is the main store (batches with no
// store); a uuid is that store.
export const storeChoice = z.union([z.uuid(), z.literal('main')]).nullish().transform((v) => v ?? undefined);
export type StoreChoice = string | undefined;

// The value for a batch's storeId column: null for the main store, the id, or undefined for "any".
export const storeFilterOf = (choice: StoreChoice): string | null | undefined => (choice === undefined ? undefined : choice === 'main' ? null : choice);

// A store of this branch that is active; the main store always is. Returns the filter value.
export async function assertStoreChoice(ctx: AuthedContext, choice: StoreChoice, db: Db = prisma) {
  const filter = storeFilterOf(choice);
  if (filter) {
    const store = await sc.findStore(ctx.user.branchId, filter, db);
    if (!store || !store.isActive) throw businessRule('INVALID_STORE', 'Choose an active store.');
  }
  return filter;
}
