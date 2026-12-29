import { createRouter } from '../../common/router.ts';
import { pharmacyController as c } from './pharmacy.controller.ts';
import { registerStockControlRoutes } from './pharmacy.stockcontrol.routes.ts';
import { registerProcurementRoutes } from './pharmacy.procurement.routes.ts';
import { registerSafetyRoutes } from './pharmacy.safety.routes.ts';
import { registerPricingRoutes } from './pharmacy.pricing.routes.ts';
import { pharmacyReportsController } from './pharmacy.reports.controller.ts';

const r = createRouter();
const read = { permission: 'pharmacy.read' } as const;

r.get('/pharmacy/overview', read, c.getOverview);

// Doctors search the list when they prescribe (OPD and the inpatient medication chart).
r.get('/pharmacy/medicines', { anyPermission: ['pharmacy.read', 'opd.consult', 'ipd.medications.order'] }, c.listMedicines);
r.post('/pharmacy/medicines', { permission: 'pharmacy.medicines.manage' }, c.createMedicine);
r.get('/pharmacy/medicines/:id', read, c.getMedicine);
r.patch('/pharmacy/medicines/:id', { permission: 'pharmacy.medicines.manage' }, c.updateMedicine);

r.get('/pharmacy/batches', read, c.listBatches);

r.get('/pharmacy/purchases', read, c.listPurchases);
r.post('/pharmacy/purchases', { permission: 'pharmacy.purchases.create' }, c.createPurchase);
r.get('/pharmacy/purchases/:id', read, c.getPurchase);

r.post('/pharmacy/adjustments', { permission: 'pharmacy.stock.adjust' }, c.createAdjustment);

r.get('/pharmacy/prescriptions', { permission: 'pharmacy.dispense' }, c.listPrescriptions);
r.get('/pharmacy/prescriptions/:visitId', { permission: 'pharmacy.dispense' }, c.getPrescription);
r.post('/pharmacy/dispense', { permission: 'pharmacy.dispense' }, c.dispense);

r.get('/pharmacy/sales', read, c.listSales);
r.post('/pharmacy/sales', { permission: 'pharmacy.dispense' }, c.createSale);
r.get('/pharmacy/sales/:id', read, c.getSale);
r.post('/pharmacy/sales/:id/cancel', { permission: 'pharmacy.sales.cancel' }, c.cancelSale);

r.post('/pharmacy/sales/:id/settle-credit', { permission: 'pharmacy.dispense' }, c.settleCredit);

r.post('/pharmacy/returns', { permission: 'pharmacy.returns.create' }, c.createReturn);
r.get('/pharmacy/returns/:id', read, c.getSaleReturn);

// Step 2: counter settings (discount limit, invoice terms) and sales held to resume.
r.get('/pharmacy/settings', read, c.getCounterSettings);
r.put('/pharmacy/settings', { permission: 'pharmacy.settings.manage' }, c.updateCounterSettings);
r.get('/pharmacy/held-sales', { permission: 'pharmacy.dispense' }, c.listHeldSales);
r.post('/pharmacy/held-sales', { permission: 'pharmacy.dispense' }, c.holdSale);
r.delete('/pharmacy/held-sales/:id', { permission: 'pharmacy.dispense' }, c.deleteHeldSale);

// Ward indents: the ward asks, the pharmacist dispenses onto the running bill.
r.get('/pharmacy/indent-medicines', { permission: 'pharmacy.indents.create' }, c.listIndentMedicines);
r.get('/pharmacy/indent-admissions/:admissionId', { permission: 'pharmacy.indents.create' }, c.getIndentAdmission);
r.get('/pharmacy/indents', { permission: 'pharmacy.indents.read' }, c.listIndents);
r.post('/pharmacy/indents', { permission: 'pharmacy.indents.create' }, c.createIndent);
r.get('/pharmacy/indents/:id', { permission: 'pharmacy.indents.read' }, c.getIndent);
r.post('/pharmacy/indents/:id/dispense', { permission: 'pharmacy.dispense' }, c.dispenseIndent);
r.post('/pharmacy/indents/:id/cancel', { permission: 'pharmacy.indents.create' }, c.cancelIndent);

// Wave 4: controlled-drug register, returns to the supplier, expiry report, generic substitutes.
r.get('/pharmacy/register', { permission: 'pharmacy.register.read' }, c.listRegister);
r.get('/pharmacy/expiry-report', read, c.expiryReport);
r.get('/pharmacy/medicines/:id/substitutes', { permission: 'pharmacy.dispense' }, c.substitutes);
r.get('/pharmacy/witnesses', { permission: 'pharmacy.stock.adjust' }, c.listWitnesses);
r.get('/pharmacy/supplier-returns', read, c.listSupplierReturns);
r.post('/pharmacy/supplier-returns', { permission: 'pharmacy.supplier_returns.manage' }, c.createSupplierReturn);
r.get('/pharmacy/supplier-returns/:id', read, c.getSupplierReturn);
r.post('/pharmacy/supplier-returns/:id/send', { permission: 'pharmacy.supplier_returns.manage' }, c.sendSupplierReturn);
r.post('/pharmacy/supplier-returns/:id/credit', { permission: 'pharmacy.supplier_returns.manage' }, c.creditSupplierReturn);

// Step 7: reports (server-aggregated tables, CSV export). Reading patient names is audited.
r.get('/pharmacy/reports/:report', { permission: 'pharmacy.reports.read' }, pharmacyReportsController.get);
r.get('/pharmacy/reports/:report/export', { permission: 'pharmacy.reports.read' }, pharmacyReportsController.exportCsv);

registerStockControlRoutes(r);
registerProcurementRoutes(r);
registerSafetyRoutes(r);
registerPricingRoutes(r);

export const pharmacyRoutes = r.router;

