import { createRouter } from '../../common/router.ts';
import { billingController as c } from './billing.controller.ts';
import { tariffsController as t } from './tariffs.controller.ts';
import { packagesController as p } from './packages.controller.ts';
import { paymentLinksController as l } from './payment-links.controller.ts';
import { refundRequestsController as rr } from './refund-requests.controller.ts';

const r = createRouter();
const read = { permission: 'billing.read' } as const;
const makeBills = { permission: 'billing.bills.create' } as const;

r.get('/billing/to-collect', read, c.toCollect);
r.get('/billing/bills', read, c.listBills);
r.post('/billing/bills', makeBills, c.createBill);
r.get('/billing/bills/:id', read, c.getBill);
r.patch('/billing/bills/:id', makeBills, c.updateBill);
// Billing staff or a discount approver may finalise; a discount also needs billing.discount.approve (checked by the service).
r.post('/billing/bills/:id/finalise', { anyPermission: ['billing.bills.create', 'billing.discount.approve'] }, c.finaliseBill);
// A final bill also needs billing.bills.cancel (checked by the service).
r.post('/billing/bills/:id/cancel', makeBills, c.cancelBill);

r.get('/billing/payments', read, c.listPayments);
r.get('/billing/payments/:id', read, c.getPayment);
// Payments and deposits. A refund is not made here: it is requested, approved by a second person and paid (below).
r.post('/billing/payments', { permission: 'billing.payments.record' }, c.createPayment);

// Two-person refunds: one person asks, a different person with billing.refunds.approve approves, then it is paid out.
r.post('/billing/refund-requests', { permission: 'billing.payments.record' }, rr.create);
r.post('/billing/refund-requests/:id/approve', { permission: 'billing.refunds.approve' }, rr.approve);
r.post('/billing/refund-requests/:id/reject', { permission: 'billing.refunds.approve' }, rr.reject);
r.post('/billing/refund-requests/:id/pay', { permission: 'billing.refunds.create' }, rr.pay);
// What waits for an approver: refund requests and discounted draft bills (each list only for who may act on it).
r.get('/billing/approvals', { anyPermission: ['billing.refunds.approve', 'billing.discount.approve'] }, rr.approvals);

r.get('/billing/patients/:patientId/account', read, c.patientAccount);
r.get('/billing/patients/:patientId/services', read, c.patientServices);
r.get('/billing/fees-pending', read, c.feesPending);
// The whole hospital's day of money is a report: head cashier, accounts and management only.
r.get('/billing/collections', { anyPermission: ['reports.read', 'accounts.post'] }, c.collections);
// Own payments with billing.payments.record; another user's also needs accounts.post (checked by the service).
r.get('/billing/shift-cash', { anyPermission: ['billing.payments.record', 'accounts.post'] }, c.shiftCash);
r.get('/billing/shift-handovers', { anyPermission: ['billing.payments.record', 'accounts.post'] }, c.listShiftHandovers);
r.post('/billing/shift-handovers', { permission: 'billing.payments.record' }, c.createShiftHandover);

// Tariffs (rate lists). Anyone who bills can read them; changing them is its own permission.
const tariffs = { permission: 'billing.tariffs.manage' } as const;
r.get('/billing/tariffs', read, t.listTariffs);
r.post('/billing/tariffs', tariffs, t.createTariff);
r.get('/billing/tariff-for-patient', read, t.tariffForPatient);
r.get('/billing/tariffs/:id', read, t.getTariff);
r.patch('/billing/tariffs/:id', tariffs, t.updateTariff);
r.put('/billing/tariffs/:id/rates', tariffs, t.setRates);

const corporates = { permission: 'billing.corporates.manage' } as const;
r.get('/billing/corporates', read, t.listCorporates);
r.post('/billing/corporates', corporates, t.createCorporate);
r.get('/billing/corporates/:id', read, t.getCorporate);
r.patch('/billing/corporates/:id', corporates, t.updateCorporate);

r.get('/billing/credit-notes', read, t.listCreditNotes);
r.post('/billing/bills/:id/credit-notes', { permission: 'billing.credit_notes.create' }, t.issueCreditNote);
// A short insurance settlement: the unpaid balance goes as a credit note, approved like a discount.
r.post('/billing/bills/:id/write-off', { permission: 'billing.discount.approve' }, t.writeOff);

// Packages: the master is its own permission; applying one is a bill edit.
const packages = { permission: 'billing.packages.manage' } as const;
r.get('/billing/packages', read, p.listPackages);
r.post('/billing/packages', packages, p.createPackage);
r.get('/billing/packages/:id', read, p.getPackage);
r.patch('/billing/packages/:id', packages, p.updatePackage);
r.post('/billing/bills/:id/package', makeBills, p.applyPackage);
r.post('/billing/bills/:id/package/remove', makeBills, p.removePackage);

// Online payment links for a final bill's balance (decision 0021). Marking one paid records a receipt.
const links = { permission: 'billing.payment_links.manage' } as const;
r.get('/billing/bills/:id/payment-links', read, l.listForBill);
r.post('/billing/bills/:id/payment-links', links, l.createLink);
r.post('/billing/payment-links/:id/cancel', links, l.cancelLink);
r.post('/billing/payment-links/:id/mark-paid', links, l.markPaid);

export const billingRoutes = r.router;
