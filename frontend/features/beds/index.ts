export { BedBoardPage } from './components/bed-board-page';
export { BedSetupPage } from './components/bed-setup-page';
export { ReservationsPage } from './components/reservations-page';
export { bedsApi } from './api/beds-api';
export {
  useBeds,
  useBed,
  useWards,
  useTariffs,
  useUpdateBedStatus,
  useCreateWard,
  useUpdateWard,
  useCreateRoom,
  useCreateBed,
  useUpdateBed,
  useCreateTariff,
  useReservations,
  useReserveBed,
  useReleaseReservation,
} from './hooks/use-beds';
export * from './types';

