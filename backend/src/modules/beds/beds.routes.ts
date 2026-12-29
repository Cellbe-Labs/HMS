import { createRouter } from '../../common/router.ts';
import { bedsController as c } from './beds.controller.ts';

const r = createRouter();

const read = { permission: 'beds.read' } as const;
const manage = { permission: 'beds.manage' } as const;
const statusUpdate = { permission: 'beds.status.update' } as const;
const reserve = { permission: 'beds.reserve' } as const;

// Specific paths before /:id parameter paths
r.get('/beds/summary', read, c.summary);
r.get('/beds/floors', read, c.listFloors);
r.post('/beds/floors', manage, c.createFloor);
r.patch('/beds/floors/:id', manage, c.updateFloor);

r.get('/beds/wards', read, c.listWards);
r.post('/beds/wards', manage, c.createWard);
r.patch('/beds/wards/:id', manage, c.updateWard);
r.post('/beds/rooms', manage, c.createRoom);
r.patch('/beds/rooms/:id', manage, c.updateRoom);

r.get('/beds/tariffs', read, c.listTariffs);
r.post('/beds/tariffs', manage, c.createTariff);

r.get('/beds/reservations', read, c.listReservations);
r.post('/beds/reservations', reserve, c.reserve);
r.post('/beds/reservations/:id/release', reserve, c.releaseReservation);

r.get('/beds', read, c.listBeds);
r.post('/beds/beds', manage, c.createBed);
r.post('/beds/beds/bulk', manage, c.createBedsBulk);
r.patch('/beds/beds/:id', manage, c.updateBed);
r.get('/beds/:id', read, c.getBed);
r.patch('/beds/:id/status', statusUpdate, c.updateBedStatus);

export const bedsRoutes = r.router;

