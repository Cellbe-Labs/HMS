export { BedBoardPage } from './components/bed-board-page';
export { BedSetupPage } from './components/bed-setup-page';
export { ReservationsPage } from './components/reservations-page';
export { BedPicker, type BedPickerStage } from './components/bed-picker';
export { bedsApi } from './api/beds-api';
export {
  useBeds,
  useBed,
  useWards,
  useFloors,
  useCreateFloor,
  useUpdateFloor,
  useUpdateRoom,
  useCreateBedsBulk,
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

