import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';

vi.mock('../beds/index.ts', () => ({ bedsService: { currentTariff: vi.fn() } }));
vi.mock('../billing/index.ts', () => ({ packagesService: { getPackage: vi.fn() } }));

import { bedsService } from '../beds/index.ts';
import { packagesService } from '../billing/index.ts';
import { estimateAmounts, estimateService } from './estimate.service.ts';

const ctx = makeCtx(['ipd.read']);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(bedsService.currentTariff).mockResolvedValue({ dailyRateMinor: 150_000, taxPercent: 5, effectiveFrom: '2026-01-01' });
});

describe('estimateAmounts', () => {
  it('multiplies the daily rate by the days and keeps whole paise', () => {
    const a = estimateAmounts({ dailyRateMinor: 333_33, taxPercent: 5, days: 3 });
    expect(a.roomMinor).toBe(99_999);
    expect(a.roomTaxMinor).toBe(5_000); // 4999.95 rounds to 5000
    expect(Number.isInteger(a.totalMinor)).toBe(true);
    expect(a.totalMinor).toBe(104_999);
  });

  it('suggests half the total, rounded up to whole ₹100', () => {
    expect(estimateAmounts({ dailyRateMinor: 100_000, taxPercent: 0, days: 3 }).depositSuggestedMinor).toBe(150_000);
    expect(estimateAmounts({ dailyRateMinor: 100_100, taxPercent: 0, days: 1 }).depositSuggestedMinor).toBe(60_000);
  });

  it('adds the package price and its tax', () => {
    const a = estimateAmounts({ dailyRateMinor: 100_000, taxPercent: 0, days: 2, packagePriceMinor: 2_500_000, packageTaxBasisPoints: 1800 });
    expect(a.packageTaxMinor).toBe(450_000);
    expect(a.totalMinor).toBe(200_000 + 2_500_000 + 450_000);
  });
});

describe('estimate', () => {
  it('uses the tariff in force today', async () => {
    const res = await estimateService.estimate(ctx, { bedType: 'PRIVATE', days: 4 });
    expect(bedsService.currentTariff).toHaveBeenCalledWith(ctx, 'PRIVATE');
    expect(res.data).toMatchObject({ roomMinor: 600_000, roomTaxMinor: 30_000, totalMinor: 630_000, package: null, depositSuggestedMinor: 320_000 });
  });

  it('refuses a bed type with no tariff', async () => {
    vi.mocked(bedsService.currentTariff).mockResolvedValue(null);
    await expect(estimateService.estimate(ctx, { bedType: 'ICU', days: 2 })).rejects.toMatchObject({ code: 'NO_TARIFF' });
  });

  it('includes a package, and refuses one no longer in use', async () => {
    vi.mocked(packagesService.getPackage).mockResolvedValue({ id: 'pkg-1', code: 'CAT', name: 'Cataract', priceMinor: 1_000_000, taxRateBasisPoints: 0, isActive: true } as any);
    const res = await estimateService.estimate(ctx, { bedType: 'GENERAL', days: 1, packageId: 'pkg-1' });
    expect(res.data.package).toMatchObject({ code: 'CAT', priceMinor: 1_000_000, taxMinor: 0 });
    expect(res.data.totalMinor).toBe(1_157_500);

    vi.mocked(packagesService.getPackage).mockResolvedValue({ id: 'pkg-1', code: 'CAT', name: 'Cataract', priceMinor: 1, taxRateBasisPoints: 0, isActive: false } as any);
    await expect(estimateService.estimate(ctx, { bedType: 'GENERAL', days: 1, packageId: 'pkg-1' })).rejects.toMatchObject({ code: 'PACKAGE_INACTIVE' });
  });
});
