import { businessRule } from '../../common/errors.ts';
import type { AuthedContext } from '../../common/request-context.ts';
import { bedsService } from '../beds/index.ts';
import { packagesService } from '../billing/index.ts';
import type { AdmissionEstimateQuery } from './ipd.schemas.ts';

// Deposits are asked in whole hundreds of rupees.
const DEPOSIT_STEP_MINOR = 100_00;

// The estimate's arithmetic, in whole paise: integers in, integers out (taxes rounded half up).
export function estimateAmounts(input: {
  dailyRateMinor: number;
  taxPercent: number;
  days: number;
  packagePriceMinor?: number;
  packageTaxBasisPoints?: number;
}) {
  const roomMinor = input.dailyRateMinor * input.days;
  const roomTaxMinor = Math.round((roomMinor * input.taxPercent) / 100);
  const packagePriceMinor = input.packagePriceMinor ?? 0;
  const packageTaxMinor = Math.round((packagePriceMinor * (input.packageTaxBasisPoints ?? 0)) / 10_000);
  const totalMinor = roomMinor + roomTaxMinor + packagePriceMinor + packageTaxMinor;
  // Half the total, rounded up to the next ₹100.
  const depositSuggestedMinor = Math.ceil(Math.ceil(totalMinor / 2) / DEPOSIT_STEP_MINOR) * DEPOSIT_STEP_MINOR;
  return { roomMinor, roomTaxMinor, packageTaxMinor, totalMinor, depositSuggestedMinor };
}

export const estimateService = {
  // Read-only: what a planned stay would cost, from the room tariff in force today and the
  // package's price. Nothing is saved, no patient is involved.
  async estimate(ctx: AuthedContext, query: AdmissionEstimateQuery) {
    const tariff = await bedsService.currentTariff(ctx, query.bedType);
    if (!tariff) throw businessRule('NO_TARIFF', 'This bed type has no room tariff for today. Set one in Ward and bed setup.');
    const pkg = query.packageId ? await packagesService.getPackage(ctx, query.packageId) : null;
    if (pkg && !pkg.isActive) throw businessRule('PACKAGE_INACTIVE', `The package ${pkg.name} is no longer in use.`);

    const amounts = estimateAmounts({
      dailyRateMinor: tariff.dailyRateMinor,
      taxPercent: tariff.taxPercent,
      days: query.days,
      packagePriceMinor: pkg?.priceMinor,
      packageTaxBasisPoints: pkg?.taxRateBasisPoints,
    });
    return {
      data: {
        bedType: query.bedType,
        days: query.days,
        dailyRateMinor: tariff.dailyRateMinor,
        taxPercent: tariff.taxPercent,
        tariffEffectiveFrom: tariff.effectiveFrom,
        roomMinor: amounts.roomMinor,
        roomTaxMinor: amounts.roomTaxMinor,
        package: pkg
          ? { id: pkg.id, code: pkg.code, name: pkg.name, priceMinor: pkg.priceMinor, taxRateBasisPoints: pkg.taxRateBasisPoints, taxMinor: amounts.packageTaxMinor }
          : null,
        totalMinor: amounts.totalMinor,
        depositSuggestedMinor: amounts.depositSuggestedMinor,
      },
    };
  },
};
