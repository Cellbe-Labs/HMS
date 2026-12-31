import type { GuardedRouter } from '../../common/router.ts';
import { procurementController as c } from './pharmacy.procurement.controller.ts';

const read = { permission: 'pharmacy.read' } as const;
const orders = { permission: 'pharmacy.purchase_orders.manage' } as const;

// Step 4: purchase orders, GRN corrections, suppliers, payables and payments, reorder suggestions.
export function registerProcurementRoutes(r: GuardedRouter) {
  r.get('/pharmacy/purchase-orders', read, c.listPurchaseOrders);
  r.post('/pharmacy/purchase-orders', orders, c.createPurchaseOrder);
  r.get('/pharmacy/purchase-orders/:id', read, c.getPurchaseOrder);
  r.patch('/pharmacy/purchase-orders/:id', orders, c.updatePurchaseOrder);
  r.post('/pharmacy/purchase-orders/:id/approve', { permission: 'pharmacy.purchase_orders.approve' }, c.approvePurchaseOrder);
  r.post('/pharmacy/purchase-orders/:id/send', orders, c.sendPurchaseOrder);
  r.post('/pharmacy/purchase-orders/:id/cancel', orders, c.cancelPurchaseOrder);

  r.post('/pharmacy/purchases/:id/update', { permission: 'pharmacy.purchases.create' }, c.updatePurchase);
  r.post('/pharmacy/purchases/:id/reverse', { permission: 'pharmacy.purchases.create' }, c.reversePurchase);

  r.get('/pharmacy/suppliers', read, c.listSuppliers);
  r.get('/pharmacy/suppliers/:id', read, c.getSupplier);
  r.patch('/pharmacy/suppliers/:id', { permission: 'pharmacy.suppliers.manage' }, c.updateSupplier);
  r.get('/pharmacy/suppliers/:id/statement', read, c.supplierStatement);

  r.get('/pharmacy/payables', read, c.listPayables);
  r.get('/pharmacy/supplier-payments', read, c.listPayments);
  r.post('/pharmacy/supplier-payments', { permission: 'pharmacy.payments.manage' }, c.createPayment);

  r.get('/pharmacy/reorder-suggestions', read, c.reorderSuggestions);
}
