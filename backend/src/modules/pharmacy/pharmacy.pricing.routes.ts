import type { GuardedRouter } from '../../common/router.ts';
import { pricingController as c } from './pharmacy.pricing.controller.ts';

const read = { permission: 'pharmacy.read' } as const;
const pricingManage = { permission: 'pharmacy.pricing.manage' } as const;

// Step 3: medicine master tools, price history, price lists, schemes, CSV import, barcode labels.
export function registerPricingRoutes(r: GuardedRouter) {
  r.get('/pharmacy/medicines/:id/price-history', read, c.priceHistory);
  // Barcode lookup for the counter and the stock screens; not shadowed by /medicines/:id.
  r.get('/pharmacy/barcode/:code', read, c.lookupBarcode);
  r.get('/pharmacy/batches/:id/label', read, c.batchLabel);

  r.get('/pharmacy/medicine-import/template', { permission: 'pharmacy.medicines.manage' }, c.importTemplate);
  r.post('/pharmacy/medicine-import', { permission: 'pharmacy.medicines.manage' }, c.importMedicines);

  // The counter picks a price list when selling, so reading is open to the dispensing roles.
  r.get('/pharmacy/price-lists', read, c.listPriceLists);
  r.post('/pharmacy/price-lists', pricingManage, c.createPriceList);
  r.get('/pharmacy/price-lists/:id', read, c.getPriceList);
  r.patch('/pharmacy/price-lists/:id', pricingManage, c.updatePriceList);
  r.delete('/pharmacy/price-lists/:id', pricingManage, c.deletePriceList);
  r.get('/pharmacy/price-lists/:id/items', read, c.listPriceListItems);
  r.put('/pharmacy/price-lists/:id/items/:medicineId', pricingManage, c.setPriceListItem);
  r.delete('/pharmacy/price-lists/:id/items/:medicineId', pricingManage, c.removePriceListItem);

  r.get('/pharmacy/schemes', read, c.listSchemes);
  r.post('/pharmacy/schemes', pricingManage, c.createScheme);
  r.patch('/pharmacy/schemes/:id', pricingManage, c.updateScheme);
  r.delete('/pharmacy/schemes/:id', pricingManage, c.deleteScheme);
}
