// Public API of the billing module for other modules (OPD, IPD, pharmacy, the patient portal ...).
// billingService.addCharge(ctx, input, tx?) adds one service-master line to the patient's open bill.
export { billingService, type AddChargeInput } from './billing.service.ts';
export { packagesService } from './packages.service.ts';
// Bill heads (room, doctor, medicines ...) for grouping a bill and its who-pays-what summary.
export { BILL_HEADS, headOf, headTotals, payableSummary, type BillHead, type HeadTotal } from './bill-heads.ts';
export { registerBillingClaimSettled } from './events/claim-settled.ts';
