import type { GuardedRouter } from '../../common/router.ts';
import { stockControlController as c } from './pharmacy.stockcontrol.controller.ts';

const read = { permission: 'pharmacy.read' } as const;
const recall = { permission: 'pharmacy.recall.manage' } as const;
const count = { permission: 'pharmacy.stock.count' } as const;
const approve = { permission: 'pharmacy.stock.count.approve' } as const;
const transfers = { permission: 'pharmacy.transfers.manage' } as const;
const stores = { permission: 'pharmacy.stores.manage' } as const;

// Stock control (step 5): batch holds and recalls, stores, counts, transfers, near expiry.
export function registerStockControlRoutes(r: GuardedRouter) {
  r.post('/pharmacy/batches/:id/hold', recall, c.holdBatch);
  r.post('/pharmacy/batches/:id/release', recall, c.releaseBatch);
  r.get('/pharmacy/recalls', recall, c.listRecalls);
  r.post('/pharmacy/recalls', recall, c.createRecall);
  r.get('/pharmacy/recalls/:id', recall, c.getRecall);
  r.get('/pharmacy/recalls/:id/patients', recall, c.recallPatients);

  r.get('/pharmacy/stores', read, c.listStores);
  r.post('/pharmacy/stores', stores, c.createStore);
  r.patch('/pharmacy/stores/:id', stores, c.updateStore);

  r.get('/pharmacy/stock-counts', count, c.listCounts);
  r.post('/pharmacy/stock-counts', count, c.createCount);
  r.get('/pharmacy/stock-counts/:id', count, c.getCount);
  r.post('/pharmacy/stock-counts/:id/counts', count, c.enterCounts);
  r.post('/pharmacy/stock-counts/:id/submit', count, c.submitCount);
  r.post('/pharmacy/stock-counts/:id/approve', approve, c.approveCount);

  r.get('/pharmacy/transfers', transfers, c.listTransfers);
  r.post('/pharmacy/transfers', transfers, c.createTransfer);
  r.get('/pharmacy/transfers/:id', transfers, c.getTransfer);
  r.post('/pharmacy/transfers/:id/issue', transfers, c.issueTransfer);
  r.post('/pharmacy/transfers/:id/receive', transfers, c.receiveTransfer);
  r.post('/pharmacy/transfers/:id/cancel', transfers, c.cancelTransfer);

  r.get('/pharmacy/near-expiry', read, c.nearExpiry);
  r.get('/pharmacy/near-expiry/rules', read, c.getNearExpiryRules);
  r.put('/pharmacy/near-expiry/rules', stores, c.saveNearExpiryRules);
  r.post('/pharmacy/batches/:id/markdown', stores, c.setMarkdown);
  r.post('/pharmacy/near-expiry/write-off', stores, c.writeOffExpired);
}
