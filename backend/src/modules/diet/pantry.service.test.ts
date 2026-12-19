import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() }, diffChanges: vi.fn(() => null) }));
vi.mock('../settings/index.ts', () => ({ settingsService: { nextId: vi.fn(async () => 'PAN-000001'), pricedServices: vi.fn(async () => new Map()) } }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map()) } }));
vi.mock('../billing/index.ts', () => ({ billingService: { changeRunningBill: vi.fn(async () => true) } }));
vi.mock('../ipd/index.ts', () => ({ ipdService: { admissionBrief: vi.fn(), listAdmissions: vi.fn() } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(),
    allergies: vi.fn(async () => ['Peanuts']),
    briefs: vi.fn(async () => new Map([['patient-1', { id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao' }]])),
  },
}));
vi.mock('./diet.repository.ts', () => ({
  dietRepository: {
    findActiveOrder: vi.fn(async () => null),
    findPantryItems: vi.fn(),
    findPantryItem: vi.fn(),
    findPantryItemByCode: vi.fn(async () => null),
    createPantryItem: vi.fn(),
    createPantryOrder: vi.fn(),
    findPantryOrder: vi.fn(),
    movePantryOrder: vi.fn(),
    setPantryCharge: vi.fn(),
  },
}));

const { ipdService } = await import('../ipd/index.ts');
const { patientsService } = await import('../patients/index.ts');
const { billingService } = await import('../billing/index.ts');
const { dietRepository: repo } = await import('./diet.repository.ts');
const { pantryService, dietNeeds, missingTags } = await import('./pantry.service.ts');

const ctx = makeCtx(['diet.pantry.order', 'diet.pantry.manage']);
const NOW = new Date('2026-12-06T04:00:00Z');

const admission = (o: Record<string, unknown> = {}) => ({ id: 'adm-1', admissionNumber: 'IP-1', patientId: 'patient-1', billId: 'bill-1', status: 'ADMITTED', wardName: 'Ward A', bedCode: 'A-1', ...o });
const patient = (o: Record<string, unknown> = {}) => ({ id: 'patient-1', mrn: 'MRN-1', fullName: 'Asha Rao', deceasedAt: null, ...o });
const item = (o: Record<string, unknown> = {}) => ({
  id: 'item-tea',
  code: 'TEA',
  name: 'Tea',
  category: 'BEVERAGE',
  priceMinor: 2000,
  taxName: 'GST 5%',
  taxRateBasisPoints: 500,
  serviceId: null,
  billCategory: 'DIET',
  hsnSac: null,
  isVeg: true,
  dietTags: [] as string[],
  isAvailable: true,
  version: 1,
  ...o,
});
const dietOrder = (o: Record<string, unknown> = {}) => ({
  id: 'do-1',
  status: 'ACTIVE',
  dietType: { id: 'type-1', name: 'Diabetic' },
  texture: 'NORMAL',
  restrictions: null,
  meals: ['BREAKFAST', 'LUNCH'],
  startAt: new Date('2026-12-01T00:00:00Z'),
  endAt: null,
  ...o,
});
const pantryOrder = (o: Record<string, unknown> = {}) => ({
  id: 'po-1',
  orderNumber: 'PAN-000001',
  admissionId: 'adm-1',
  patientId: 'patient-1',
  wardName: 'Ward A',
  bedCode: 'A-1',
  orderedFor: 'PATIENT',
  notes: null,
  status: 'PLACED',
  totalMinor: 4200,
  dietOverrideReason: null,
  placedBy: ctx.user.id,
  createdAt: NOW,
  preparingAt: null,
  deliveredAt: null,
  deliveredBy: null,
  cancelledAt: null,
  cancelReason: null,
  billId: null,
  chargeNote: null,
  version: 1,
  lines: [{ id: 'l1', itemId: 'item-tea', code: 'TEA', name: 'Tea', category: 'BEVERAGE', billCategory: 'DIET', hsnSac: null, quantity: 2, unitPriceMinor: 2000, taxName: 'GST 5%', taxRateBasisPoints: 500, taxMinor: 200, totalMinor: 4200 }],
  ...o,
});

const orderInput = (o: Record<string, unknown> = {}) => ({ orderedFor: 'PATIENT' as const, lines: [{ itemId: 'item-tea', quantity: 2 }], notes: null, dietOverride: false, dietOverrideReason: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ipdService.admissionBrief).mockResolvedValue(admission() as never);
  vi.mocked(patientsService.brief).mockResolvedValue(patient() as never);
  vi.mocked(repo.findActiveOrder).mockResolvedValue(null);
  vi.mocked(repo.findPantryItems).mockResolvedValue([item()] as never);
  vi.mocked(repo.createPantryOrder).mockImplementation(async (data, lines) => pantryOrder({ ...data, lines }) as never);
  vi.mocked(repo.movePantryOrder).mockImplementation(async (_id, _from, data) => pantryOrder(data as never) as never);
  vi.mocked(repo.setPantryCharge).mockImplementation(async (_id, data) => pantryOrder({ status: 'DELIVERED', ...data }) as never);
});

describe('diet rules', () => {
  it('reads nil by mouth and needs from the diet order', () => {
    expect(dietNeeds(dietOrder({ meals: [] }) as never).nilByMouth).toBe(true);
    expect(dietNeeds(dietOrder({ restrictions: 'NPO after midnight' }) as never).nilByMouth).toBe(true);
    expect(dietNeeds(dietOrder() as never).needs).toEqual(['SUGAR_FREE']);
  });

  it('ignores items the patient does not eat', () => {
    expect(missingTags({ category: 'TOILETRY', dietTags: [] }, ['SUGAR_FREE'])).toEqual([]);
    expect(missingTags({ category: 'BEVERAGE', dietTags: [] }, ['LIQUID', 'SUGAR_FREE'])).toEqual(['SUGAR_FREE']);
  });
});

describe('placing an order', () => {
  it('copies the menu price and tax onto the lines at order time', async () => {
    const result = await pantryService.placeOrder(ctx, 'adm-1', orderInput());
    const [data, lines] = vi.mocked(repo.createPantryOrder).mock.calls[0]!;
    expect(lines[0]).toMatchObject({ code: 'TEA', name: 'Tea', unitPriceMinor: 2000, taxName: 'GST 5%', taxRateBasisPoints: 500, taxMinor: 200, totalMinor: 4200, billCategory: 'DIET' });
    expect(data).toMatchObject({ totalMinor: 4200, wardName: 'Ward A', bedCode: 'A-1', orderNumber: 'PAN-000001', patientId: 'patient-1' });
    expect(result.totalMinor).toBe(4200);
    expect(billingService.changeRunningBill).not.toHaveBeenCalled();
  });

  it('refuses a discharged patient', async () => {
    vi.mocked(ipdService.admissionBrief).mockResolvedValue(admission({ status: 'DISCHARGED' }) as never);
    await expect(pantryService.placeOrder(ctx, 'adm-1', orderInput())).rejects.toMatchObject({ code: 'ADMISSION_NOT_ACTIVE' });
    expect(repo.createPantryOrder).not.toHaveBeenCalled();
  });

  it('refuses a deceased patient', async () => {
    vi.mocked(patientsService.brief).mockResolvedValue(patient({ deceasedAt: NOW }) as never);
    await expect(pantryService.placeOrder(ctx, 'adm-1', orderInput())).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
    expect(repo.createPantryOrder).not.toHaveBeenCalled();
  });

  it('refuses patient food under a nil-by-mouth diet, but allows attendant orders', async () => {
    vi.mocked(repo.findActiveOrder).mockResolvedValue(dietOrder({ meals: [] }) as never);
    await expect(pantryService.placeOrder(ctx, 'adm-1', orderInput())).rejects.toMatchObject({ code: 'NIL_BY_MOUTH' });
    expect(repo.createPantryOrder).not.toHaveBeenCalled();
    await pantryService.placeOrder(ctx, 'adm-1', orderInput({ orderedFor: 'ATTENDANT' }));
    expect(repo.createPantryOrder).toHaveBeenCalledTimes(1);
  });

  it('needs an override with a reason when an item does not suit the diet', async () => {
    vi.mocked(repo.findActiveOrder).mockResolvedValue(dietOrder() as never);
    await expect(pantryService.placeOrder(ctx, 'adm-1', orderInput())).rejects.toMatchObject({ code: 'DIET_CONFLICT' });
    await expect(pantryService.placeOrder(ctx, 'adm-1', orderInput({ dietOverride: true }))).rejects.toMatchObject({ code: 'OVERRIDE_REASON_REQUIRED' });
    expect(repo.createPantryOrder).not.toHaveBeenCalled();
    await pantryService.placeOrder(ctx, 'adm-1', orderInput({ dietOverride: true, dietOverrideReason: 'Doctor allowed one cup' }));
    expect(vi.mocked(repo.createPantryOrder).mock.calls[0]![0]).toMatchObject({ dietOverrideReason: 'Doctor allowed one cup' });
  });

  it('needs no override when items carry the diet tags', async () => {
    vi.mocked(repo.findActiveOrder).mockResolvedValue(dietOrder() as never);
    vi.mocked(repo.findPantryItems).mockResolvedValue([item({ dietTags: ['SUGAR_FREE'] })] as never);
    await pantryService.placeOrder(ctx, 'adm-1', orderInput({ dietOverride: true, dietOverrideReason: 'not needed' }));
    expect(vi.mocked(repo.createPantryOrder).mock.calls[0]![0]).toMatchObject({ dietOverrideReason: null });
  });

  it('refuses an unavailable item', async () => {
    vi.mocked(repo.findPantryItems).mockResolvedValue([item({ isAvailable: false })] as never);
    await expect(pantryService.placeOrder(ctx, 'adm-1', orderInput())).rejects.toMatchObject({ code: 'PANTRY_ITEM_UNAVAILABLE' });
  });
});

describe('the queue', () => {
  it('charges the running bill once, on delivery, with the copied price', async () => {
    vi.mocked(repo.findPantryOrder).mockResolvedValue(pantryOrder({ status: 'PREPARING' }) as never);
    const result = await pantryService.deliver(ctx, 'po-1', { version: 1 });
    expect(billingService.changeRunningBill).toHaveBeenCalledTimes(1);
    expect(vi.mocked(billingService.changeRunningBill).mock.calls[0]![1]).toBe('bill-1');
    expect(vi.mocked(billingService.changeRunningBill).mock.calls[0]![2].add).toEqual([
      expect.objectContaining({ code: 'TEA', quantity: 2, unitPriceMinor: 2000, tax: { name: 'GST 5%', rateBasisPoints: 500 }, category: 'DIET' }),
    ]);
    expect(repo.setPantryCharge).toHaveBeenCalledWith('po-1', { billId: 'bill-1', chargeNote: null }, expect.anything());
    expect(result.billId).toBe('bill-1');

    // Delivering again is refused, so the bill is not charged twice.
    vi.mocked(repo.findPantryOrder).mockResolvedValue(pantryOrder({ status: 'DELIVERED', version: 2 }) as never);
    await expect(pantryService.deliver(ctx, 'po-1', { version: 2 })).rejects.toMatchObject({ code: 'PANTRY_ORDER_CLOSED' });
    expect(billingService.changeRunningBill).toHaveBeenCalledTimes(1);
  });

  it('does not charge when a concurrent delivery already moved the order', async () => {
    vi.mocked(repo.findPantryOrder).mockResolvedValue(pantryOrder() as never);
    vi.mocked(repo.movePantryOrder).mockRejectedValueOnce(new Error('Record not found'));
    await expect(pantryService.deliver(ctx, 'po-1', { version: 1 })).rejects.toMatchObject({ code: 'STALE_RECORD' });
    expect(billingService.changeRunningBill).not.toHaveBeenCalled();
  });

  it('keeps a note when the stay has no running bill', async () => {
    vi.mocked(repo.findPantryOrder).mockResolvedValue(pantryOrder() as never);
    vi.mocked(ipdService.admissionBrief).mockResolvedValue(admission({ billId: null }) as never);
    await pantryService.deliver(ctx, 'po-1', { version: 1 });
    expect(billingService.changeRunningBill).not.toHaveBeenCalled();
    expect(repo.setPantryCharge).toHaveBeenCalledWith('po-1', { billId: null, chargeNote: expect.stringContaining('no running bill') }, expect.anything());
  });

  it('never charges a cancelled order', async () => {
    vi.mocked(repo.findPantryOrder).mockResolvedValue(pantryOrder() as never);
    const result = await pantryService.cancel(ctx, 'po-1', { version: 1, reason: 'Patient asleep' });
    expect(result.status).toBe('CANCELLED');
    expect(billingService.changeRunningBill).not.toHaveBeenCalled();
    vi.mocked(repo.findPantryOrder).mockResolvedValue(pantryOrder({ status: 'CANCELLED', version: 2 }) as never);
    await expect(pantryService.deliver(ctx, 'po-1', { version: 2 })).rejects.toMatchObject({ code: 'PANTRY_ORDER_CLOSED' });
    expect(billingService.changeRunningBill).not.toHaveBeenCalled();
  });
});
