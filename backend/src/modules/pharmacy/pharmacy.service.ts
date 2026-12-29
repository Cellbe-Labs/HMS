// The pharmacy service, assembled from one file per area so each stays small.
import { catalogService } from './pharmacy.catalog.service.ts';
import { purchasesService } from './pharmacy.purchases.service.ts';
import { adjustmentsService } from './pharmacy.adjustments.service.ts';
import { salesService } from './pharmacy.sales.service.ts';
import { returnsService } from './pharmacy.returns.service.ts';
import { indentsService } from './pharmacy.indents.service.ts';
import { registerService } from './pharmacy.register.service.ts';
import { grnService } from './pharmacy.grn.service.ts';
import { procurementService } from './pharmacy.procurement.service.ts';
import { accountingService } from './pharmacy.accounting.service.ts';
import { stockControlService } from './pharmacy.stockcontrol.service.ts';
import { counterService } from './pharmacy.counter.service.ts';
import { pricingService } from './pharmacy.pricing.service.ts';

export {
  allocateFirstExpiry,
  allergyMatches,
  needsPrescriber,
  returnedPerLine,
  wardBillCategory,
  SUPPLIER_RETURN_WINDOW_DAYS,
} from './pharmacy.shared.ts';

export const pharmacyService = {
  ...catalogService,
  ...purchasesService,
  // Step 4: the fuller goods received note replaces the plain one above.
  ...grnService,
  ...procurementService,
  ...adjustmentsService,
  ...salesService,
  ...returnsService,
  ...indentsService,
  ...registerService,
  ...accountingService,
  ...stockControlService,
  ...counterService,
  ...pricingService,
};
