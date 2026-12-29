import { auditService } from '../../audit/index.ts';
import { businessRule } from '../../common/errors.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { dayRangeIn } from '../../common/time-zone.ts';
import { prisma } from '../../database/client.ts';
import { pharmacyService } from '../pharmacy/index.ts';
import { settingsService } from '../settings/index.ts';
import { documentEntries, documentNarration, refTypeOf, voucherTypeOf, type PostableDocument } from './accounts.documents.ts';
import { accountsRepository as repo } from './accounts.repository.ts';
import { MAX_RANGE_DAYS, type PharmacyPostingsQuery, type RangeQuery } from './accounts.schemas.ts';
import { ensureChart, postVoucher, rupees, systemLedgers, today } from './accounts.service.ts';

const MAX_PER_CALL = 300;
const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);

async function documentsIn(ctx: AuthedContext, range: RangeQuery) {
  const days = (dayDate(range.to).getTime() - dayDate(range.from).getTime()) / 86_400_000;
  if (days < 0 || days > MAX_RANGE_DAYS) throw businessRule('INVALID_RANGE', `Choose a range of at most ${MAX_RANGE_DAYS} days, ending after it starts.`);
  const { timezone } = await settingsService.getHospitalSummary(ctx.user.hospitalId);
  return pharmacyService.postingDocuments(ctx, { start: dayRangeIn(timezone, range.from).start, end: dayRangeIn(timezone, range.to).end });
}

// Posts one pharmacy document as its own voucher, once. Returns false when it was already posted.
// `db` is the caller's transaction.
export async function postDocument(ctx: AuthedContext, d: PostableDocument, db: Parameters<typeof postVoucher>[2]) {
  await repo.lock(`document:${refTypeOf(d)}:${d.id}`, db);
  if ((await repo.postedRefs(ctx.user.branchId, [d.id], db)).has(`${refTypeOf(d)}:${d.id}`)) return false;
  const ledgers = await systemLedgers(ctx, db);
  const lines = documentEntries(ledgers, d);
  if (lines.length === 0) return false;
  await postVoucher(
    ctx,
    { type: voucherTypeOf(d), voucherDate: d.day, narration: documentNarration(d), lines, source: 'DOCUMENT', postings: [{ refType: refTypeOf(d), refId: d.id, refNumber: d.number }] },
    db,
  );
  return true;
}

export const accountsPharmacyService = {
  // Every pharmacy document in a range with where the books have it: its own voucher, the day-end
  // journal, or still pending. Sales to patients are on a bill and are not listed.
  async postingStatus(ctx: AuthedContext, query: PharmacyPostingsQuery) {
    const docs = (await documentsIn(ctx, query)).filter((d) => !query.type || d.type === query.type);
    const posted = new Map((await repo.postingsFor(ctx.user.branchId, docs.map((d) => d.id))).map((p) => [`${p.refType}:${p.refId}`, p.voucher]));
    const rows = docs
      .map((d) => {
        const v = posted.get(`${refTypeOf(d)}:${d.id}`);
        return {
          type: d.type,
          documentId: d.id,
          documentNumber: d.number,
          day: d.day,
          totalMinor: d.totalMinor,
          taxMinor: d.taxMinor,
          status: v ? ('POSTED' as const) : ('PENDING' as const),
          voucher: v ? { id: v.id, voucherNumber: v.voucherNumber, source: v.source } : null,
        };
      })
      .filter((r) => !query.status || r.status === query.status)
      .sort((a, b) => b.day.localeCompare(a.day) || a.documentNumber.localeCompare(b.documentNumber));
    return {
      from: query.from,
      to: query.to,
      postedCount: rows.filter((r) => r.status === 'POSTED').length,
      pendingCount: rows.filter((r) => r.status === 'PENDING').length,
      pendingMinor: rows.filter((r) => r.status === 'PENDING').reduce((s, r) => s + r.totalMinor, 0),
      rows: rows.slice(0, 500),
    };
  },

  // Posts each pending document of the range as its own voucher (at most 300 a call; run it again for
  // more). Safe to repeat: a document already posted is skipped.
  async postPending(ctx: AuthedContext, range: RangeQuery) {
    const day = await today(ctx);
    if (range.to > day) throw businessRule('DATE_IN_FUTURE', 'Choose dates up to today.');
    const docs = await documentsIn(ctx, range);
    const done = await repo.postedRefs(ctx.user.branchId, docs.map((d) => d.id));
    const pending = docs.filter((d) => !done.has(`${refTypeOf(d)}:${d.id}`));
    let posted = 0;
    let postedMinor = 0;
    for (const d of pending.slice(0, MAX_PER_CALL)) {
      const made = await prisma.$transaction(async (tx) => {
        await ensureChart(ctx, tx);
        return postDocument(ctx, d, tx);
      });
      if (made) {
        posted += 1;
        postedMinor += d.totalMinor;
      }
    }
    await auditService.record(ctx, { action: 'create', entity: 'account_voucher', summary: `Posted ${posted} pending pharmacy documents (${rupees(postedMinor)}) for ${range.from} to ${range.to}` });
    return { postedCount: posted, postedMinor, remainingCount: pending.length - posted };
  },
};

