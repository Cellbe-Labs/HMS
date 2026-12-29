import type { paths } from '@/shared/api/openapi';
import type { components } from '@/shared/api/openapi';
import type {
  BedBoardSummaryResponse,
  BedDetail,
  BedFloor,
  CreateBedFloorInput,
  CreateBedsBulkInput,
  UpdateBedFloorInput,
  UpdateRoomInput,
  BedOccupantSummary,
  BedReservation,
  BedSummary,
  BedTariffSummary,
  CreateBedInput,
  CreateBedReservationInput,
  CreateBedTariffInput,
  CreateRoomInput,
  CreateWardInput,
  RoomSummary,
  UpdateBedInput,
  UpdateBedStatusInput,
  UpdateWardInput,
  WardSummary,
} from './types';

// Compile-time checks: will fail tsc if frontend types deviate from openapi.d.ts
type ApiSchemas = components['schemas'];

type AssertSubtype<T extends Expected, Expected> = T;

export type _CheckBedSummary = AssertSubtype<BedSummary, ApiSchemas['BedSummary']>;
export type _CheckBedDetail = AssertSubtype<BedDetail, ApiSchemas['BedDetail']>;
export type _CheckBedOccupant = AssertSubtype<BedOccupantSummary, ApiSchemas['BedOccupantSummary']>;
export type _CheckWardSummary = AssertSubtype<WardSummary, ApiSchemas['WardSummary']>;
export type _CheckRoomSummary = AssertSubtype<RoomSummary, ApiSchemas['RoomSummary']>;
export type _CheckBedTariff = AssertSubtype<BedTariffSummary, ApiSchemas['BedTariffSummary']>;
export type _CheckUpdateBedStatus = AssertSubtype<UpdateBedStatusInput, ApiSchemas['UpdateBedStatusInput']>;
export type _CheckCreateWard = AssertSubtype<CreateWardInput, ApiSchemas['CreateWardInput']>;
export type _CheckUpdateWard = AssertSubtype<UpdateWardInput, ApiSchemas['UpdateWardInput']>;
export type _CheckCreateRoom = AssertSubtype<CreateRoomInput, ApiSchemas['CreateRoomInput']>;
export type _CheckCreateBed = AssertSubtype<CreateBedInput, ApiSchemas['CreateBedInput']>;
export type _CheckUpdateBed = AssertSubtype<UpdateBedInput, ApiSchemas['UpdateBedInput']>;
export type _CheckCreateTariff = AssertSubtype<CreateBedTariffInput, ApiSchemas['CreateBedTariffInput']>;


// Reservations: the list, create and release responses and the create body.
type ReservationsList = paths['/beds/reservations']['get']['responses']['200']['content']['application/json'];
export type _CheckReservationsList = AssertSubtype<BedReservation[], NonNullable<ReservationsList['data']>>;
export type _CheckReserve = AssertSubtype<BedReservation, paths['/beds/reservations']['post']['responses']['201']['content']['application/json']['data']>;
export type _CheckRelease = AssertSubtype<BedReservation, paths['/beds/reservations/{id}/release']['post']['responses']['200']['content']['application/json']['data']>;
export type _CheckReserveBody = AssertSubtype<CreateBedReservationInput, paths['/beds/reservations']['post']['requestBody']['content']['application/json']>;

// Floors, room edits and adding several beds at once.
export type _CheckBedFloor = AssertSubtype<BedFloor, ApiSchemas["BedFloor"]>;
export type _CheckFloorsList = AssertSubtype<BedFloor[], paths["/beds/floors"]["get"]["responses"]["200"]["content"]["application/json"]["data"]>;
export type _CheckCreateFloor = AssertSubtype<CreateBedFloorInput, ApiSchemas["CreateBedFloorInput"]>;
export type _CheckUpdateFloor = AssertSubtype<UpdateBedFloorInput, ApiSchemas["UpdateBedFloorInput"]>;
export type _CheckUpdateRoom = AssertSubtype<UpdateRoomInput, ApiSchemas["UpdateRoomInput"]>;
export type _CheckCreateBedsBulk = AssertSubtype<CreateBedsBulkInput, ApiSchemas["CreateBedsBulkInput"]>;
export type _CheckBedsBulk = AssertSubtype<BedDetail[], paths["/beds/beds/bulk"]["post"]["responses"]["201"]["content"]["application/json"]["data"]>;

export type _CheckBedBoardSummary = AssertSubtype<BedBoardSummaryResponse, ApiSchemas["BedBoardSummaryResponse"]>;
