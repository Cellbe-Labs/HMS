import { createRouter } from '../../common/router.ts';
import { dietController as c } from './diet.controller.ts';
import { pantryController as p } from './pantry.controller.ts';

const r = createRouter();
const read = { permission: 'diet.read' } as const;

r.get('/diet/types', read, c.listTypes);
r.post('/diet/types', { permission: 'diet.masters.manage' }, c.createType);
r.patch('/diet/types/:id', { permission: 'diet.masters.manage' }, c.updateType);

r.get('/diet/admissions/:admissionId', read, c.admissionDiet);
r.post('/diet/admissions/:admissionId/orders', { permission: 'diet.orders.manage' }, c.createOrder);
r.post('/diet/orders/:id/stop', { permission: 'diet.orders.manage' }, c.stopOrder);

r.get('/diet/kitchen', read, c.kitchen);
r.post('/diet/kitchen/served', { permission: 'diet.kitchen.manage' }, c.markServed);

// Pantry: the menu, orders to the bed, and the pantry's queue.
const orderOrManage = { anyPermission: ['diet.pantry.order', 'diet.pantry.manage'] } as const;
r.get('/diet/pantry/items', { anyPermission: ['diet.read', 'diet.pantry.order', 'diet.pantry.manage'] }, p.listItems);
r.post('/diet/pantry/items', { permission: 'diet.pantry.manage' }, p.createItem);
r.patch('/diet/pantry/items/:id', { permission: 'diet.pantry.manage' }, p.updateItem);
r.get('/diet/pantry/admitted', orderOrManage, p.admitted);
r.get('/diet/pantry/admissions/:admissionId', orderOrManage, p.orderContext);
r.post('/diet/pantry/admissions/:admissionId/orders', { permission: 'diet.pantry.order' }, p.placeOrder);
r.get('/diet/pantry/orders', { anyPermission: ['diet.read', 'diet.pantry.order', 'diet.pantry.manage'] }, p.listOrders);
r.post('/diet/pantry/orders/:id/preparing', { permission: 'diet.pantry.manage' }, p.startPreparing);
r.post('/diet/pantry/orders/:id/delivered', { permission: 'diet.pantry.manage' }, p.deliver);
r.post('/diet/pantry/orders/:id/cancel', orderOrManage, p.cancel);

export const dietRoutes = r.router;
