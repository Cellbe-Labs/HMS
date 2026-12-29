import { apiRequest, type Page } from '@/shared/lib/api-client';
import type {
  BedBoardSummaryResponse,
  BedDetail,
  BedFloor,
  CreateBedFloorInput,
  CreateBedsBulkInput,
  UpdateBedFloorInput,
  UpdateRoomInput,
  BedReservation,
  CreateBedReservationInput,
  ListReservationsQuery,
  BedSummary,
  BedTariffSummary,
  CreateBedInput,
  CreateBedTariffInput,
  CreateRoomInput,
  CreateWardInput,
  ListBedsQuery,
  RoomSummary,
  UpdateBedInput,
  UpdateBedStatusInput,
  UpdateWardInput,
  WardSummary,
} from '../types';

export const bedsApi = {
  boardSummary(): Promise<{ data: BedBoardSummaryResponse }> {
    return apiRequest<{ data: BedBoardSummaryResponse }>('/beds/summary');
  },

  listBeds(query?: ListBedsQuery): Promise<{ data: BedSummary[] }> {
    const params = new URLSearchParams();
    if (query?.wardId) params.append('wardId', query.wardId);
    if (query?.floorId) params.append('floorId', query.floorId);
    if (query?.bedType) params.append('bedType', query.bedType);
    if (query?.status) params.append('status', query.status);
    if (query?.search) params.append('search', query.search);

    const qs = params.toString();
    return apiRequest<{ data: BedSummary[] }>(`/beds${qs ? `?${qs}` : ''}`);
  },

  getBed(id: string): Promise<{ data: BedDetail }> {
    return apiRequest<{ data: BedDetail }>(`/beds/${id}`);
  },

  updateStatus(id: string, body: UpdateBedStatusInput): Promise<{ data: BedDetail }> {
    return apiRequest<{ data: BedDetail }>(`/beds/${id}/status`, {
      method: 'PATCH',
      body,
    });
  },

  listFloors(): Promise<{ data: BedFloor[] }> {
    return apiRequest<{ data: BedFloor[] }>('/beds/floors');
  },

  createFloor(body: CreateBedFloorInput, idempotencyKey?: string): Promise<{ data: BedFloor }> {
    return apiRequest<{ data: BedFloor }>('/beds/floors', { method: 'POST', body, idempotencyKey });
  },

  updateFloor(id: string, body: UpdateBedFloorInput): Promise<{ data: BedFloor }> {
    return apiRequest<{ data: BedFloor }>(`/beds/floors/${id}`, { method: 'PATCH', body });
  },

  updateRoom(id: string, body: UpdateRoomInput): Promise<{ data: RoomSummary }> {
    return apiRequest<{ data: RoomSummary }>(`/beds/rooms/${id}`, { method: 'PATCH', body });
  },

  createBedsBulk(body: CreateBedsBulkInput, idempotencyKey?: string): Promise<{ data: BedDetail[] }> {
    return apiRequest<{ data: BedDetail[] }>('/beds/beds/bulk', { method: 'POST', body, idempotencyKey });
  },

  listWards(): Promise<{ data: WardSummary[] }> {
    return apiRequest<{ data: WardSummary[] }>('/beds/wards');
  },

  createWard(body: CreateWardInput): Promise<{ data: WardSummary }> {
    return apiRequest<{ data: WardSummary }>('/beds/wards', {
      method: 'POST',
      body,
    });
  },

  updateWard(id: string, body: UpdateWardInput): Promise<{ data: WardSummary }> {
    return apiRequest<{ data: WardSummary }>(`/beds/wards/${id}`, {
      method: 'PATCH',
      body,
    });
  },

  createRoom(body: CreateRoomInput): Promise<{ data: RoomSummary }> {
    return apiRequest<{ data: RoomSummary }>('/beds/rooms', {
      method: 'POST',
      body,
    });
  },

  createBed(body: CreateBedInput): Promise<{ data: BedDetail }> {
    return apiRequest<{ data: BedDetail }>('/beds/beds', {
      method: 'POST',
      body,
    });
  },

  updateBed(id: string, body: UpdateBedInput): Promise<{ data: BedDetail }> {
    return apiRequest<{ data: BedDetail }>(`/beds/beds/${id}`, {
      method: 'PATCH',
      body,
    });
  },

  listTariffs(bedType?: string): Promise<{ data: BedTariffSummary[] }> {
    const qs = bedType ? `?bedType=${encodeURIComponent(bedType)}` : '';
    return apiRequest<{ data: BedTariffSummary[] }>(`/beds/tariffs${qs}`);
  },

  createTariff(body: CreateBedTariffInput): Promise<{ data: BedTariffSummary }> {
    return apiRequest<{ data: BedTariffSummary }>('/beds/tariffs', {
      method: 'POST',
      body,
    });
  },

  listReservations(query: ListReservationsQuery): Promise<Page<BedReservation>> {
    return apiRequest<Page<BedReservation>>('/beds/reservations', { query: { ...query } });
  },

  reserve(body: CreateBedReservationInput, idempotencyKey?: string): Promise<{ data: BedReservation }> {
    return apiRequest<{ data: BedReservation }>('/beds/reservations', { method: 'POST', body, idempotencyKey });
  },

  releaseReservation(id: string, body: { version: number; reason: string | null }): Promise<{ data: BedReservation }> {
    return apiRequest<{ data: BedReservation }>(`/beds/reservations/${id}/release`, { method: 'POST', body });
  },
};
