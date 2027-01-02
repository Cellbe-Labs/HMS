// billingService.changeRunningBill: what Pharmacy ward indents add to and take off an IPD running bill.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule, tx } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../../common/events.ts', () => ({ publish: vi.fn() }));
vi.mock('../settings/index.ts', () => ({ settingsService: { nextId: vi.fn(), getHospitalSummary: vi.fn(), pricedServices: vi.fn() } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../patients/index.ts', () => ({ patientsService: { brief: vi.fn(), briefs: vi.fn() } }));
vi.mock('./billing.repository.ts', () => ({
  billingRepository: { findBill: vi.fn(), updateBill: vi.fn(), replaceItems: vi.fn(), draftBills: vi.fn(), findLiveBillByNote: vi.fn(), createBill: vi.fn() },
}));

const { billingService } = await import('./billing.service.ts');
const { billingRepository: repo } = await import('./billing.repository.ts');

const pharmacist = makeCtx(['pharmacy.dispense']);
const item = (code: string, quantity: number, unitPriceMinor: number, category = 'PHARMACY') => ({
  serviceId: null,
  code,
  name: code,
  category,
  hsnSac: null,
  quantity,
  unitPriceMinor,
  discountMinor: 0,
  taxName: 'GST 5%',
  taxRateBasisPoints: 500,
  taxMinor: Math.round((quantity * unitPriceMinor * 5) / 100),
  totalMinor: quantity * unitPriceMinor + Math.round((quantity * unitPriceMinor * 5) / 100),
});
const draft = (items: ReturnType<typeof item>[], status = 'DRAFT') => ({ id: 'bill-1', patientId: 'patient-1', status, version: 3, items });

describe('changeRunningBill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(repo.updateBill).mockImplementation(async (_id, data) => ({ ...draft([item('ROOM-GEN', 1, 100000, 'ROOM')]), totalMinor: 0, ...(data as object) }) as never);
  });

  it('claims the bill row before reading its lines, then adds medicine lines and new totals', async () => {
    vi.mocked(repo.findBill).mockResolvedValue(draft([]) as never);
    const ok = await billingService.changeRunningBill(pharmacist, 'bill-1', { summary: 'Indent', add: [{ code: 'PCM', name: 'Paracetamol', quantity: 10, unitPriceMinor: 200, tax: { name: 'GST 5%', rateBasisPoints: 500 } }] }, tx as never);
    expect(ok).toBe(true);
    expect(vi.mocked(repo.updateBill).mock.calls[0]).toEqual(['bill-1', { updatedBy: pharmacist.user.id }, tx]);
    const lines = vi.mocked(repo.replaceItems).mock.calls[0]![1];
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ code: 'PCM', category: 'PHARMACY', quantity: 10, taxMinor: 100, totalMinor: 2100, position: 1 });
    expect(vi.mocked(repo.updateBill).mock.calls[1]![1]).toMatchObject({ subtotalMinor: 102000, taxMinor: 5100, totalMinor: 107100 });
  });

  it('stores the HSN code given with an added line, and none when it is left out', async () => {
    vi.mocked(repo.findBill).mockResolvedValue(draft([]) as never);
    const tax = { name: 'GST 5%', rateBasisPoints: 500 };
    await billingService.changeRunningBill(pharmacist, 'bill-1', { summary: 'Indent', add: [{ code: 'PCM', name: 'Paracetamol', quantity: 1, unitPriceMinor: 200, tax, hsnSac: '3004' }, { code: 'ORS', name: 'ORS', quantity: 1, unitPriceMinor: 100, tax }] }, tx as never);
    const lines = vi.mocked(repo.replaceItems).mock.calls[0]![1];
    expect(lines[1]).toMatchObject({ code: 'PCM', hsnSac: '3004' });
    expect(lines[2]).toMatchObject({ code: 'ORS', hsnSac: null });
  });

  it('takes returned medicines off the newest matching lines and drops emptied lines', async () => {
    vi.mocked(repo.updateBill).mockResolvedValueOnce(draft([item('PCM', 4, 200), item('PCM', 6, 200), item('PCM', 5, 300)]) as never);
    vi.mocked(repo.findBill).mockResolvedValue(draft([]) as never);
    await billingService.changeRunningBill(pharmacist, 'bill-1', { summary: 'Return', credit: [{ code: 'PCM', unitPriceMinor: 200, quantity: 7 }] }, tx as never);
    const lines = vi.mocked(repo.replaceItems).mock.calls[0]![1];
    expect(lines.map((l) => [l.code, l.quantity, l.unitPriceMinor])).toEqual([
      ['PCM', 3, 200],
      ['PCM', 5, 300],
    ]);
    expect(lines[0]).toMatchObject({ taxMinor: 30, totalMinor: 630 });
  });

  it('refuses to take off more than the bill holds', async () => {
    vi.mocked(repo.findBill).mockResolvedValue(draft([]) as never);
    vi.mocked(repo.updateBill).mockResolvedValueOnce(draft([item('PCM', 2, 200)]) as never);
    await expect(billingService.changeRunningBill(pharmacist, 'bill-1', { summary: 'x', credit: [{ code: 'PCM', unitPriceMinor: 200, quantity: 3 }] }, tx as never)).rejects.toMatchObject({
      code: 'CREDIT_OVER_BILL',
    });
  });

  it('changes nothing once the bill is final', async () => {
    vi.mocked(repo.findBill).mockResolvedValue(draft([], 'FINAL') as never);
    expect(await billingService.changeRunningBill(pharmacist, 'bill-1', { summary: 'x', add: [] }, tx as never)).toBe(false);
    expect(repo.updateBill).not.toHaveBeenCalled();
  });

  it('changes nothing when the bill was finalised while waiting for the claim', async () => {
    vi.mocked(repo.findBill).mockResolvedValue(draft([]) as never);
    vi.mocked(repo.updateBill).mockResolvedValueOnce(draft([], 'FINAL') as never);
    expect(await billingService.changeRunningBill(pharmacist, 'bill-1', { summary: 'x', add: [] }, tx as never)).toBe(false);
    expect(repo.replaceItems).not.toHaveBeenCalled();
  });
});

describe('draft bills and the appointment fee bill', () => {
  it('lists the patient\'s draft bills besides the stay bill, lean', async () => {
    vi.mocked(repo.draftBills).mockResolvedValueOnce([{ id: 'b1', source: 'OPD', note: 'Lab order', totalMinor: 110000, createdAt: new Date('2027-01-01') }] as never);
    const rows = await billingService.draftBillsForPatient(pharmacist, 'pat-1', 'stay-1', tx as never);
    expect(repo.draftBills).toHaveBeenCalledWith(expect.any(String), 'pat-1', 'stay-1', tx);
    expect(rows).toEqual([{ id: 'b1', source: 'OPD', note: 'Lab order', totalMinor: 110000, createdAt: new Date('2027-01-01') }]);
  });

  it('returns the bill already made for an appointment instead of billing the fee twice', async () => {
    vi.mocked(repo.findLiveBillByNote).mockResolvedValueOnce({ id: 'bill-7', status: 'DRAFT' } as never);
    const res = await billingService.createAppointmentFeeBill(pharmacist, { patientId: 'pat-1', appointmentId: 'a1', feeName: 'Consultation: Dr X', feeMinor: 80000 }, tx as never);
    expect(res).toEqual({ billId: 'bill-7', created: false });
    expect(repo.createBill).not.toHaveBeenCalled();
  });
});
