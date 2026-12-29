import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CACHE, POLL } from "@/shared/lib/query-policy";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { bedsApi } from '../api/beds-api';
import type {
  CreateBedInput,
  CreateBedFloorInput,
  CreateBedsBulkInput,
  UpdateBedFloorInput,
  UpdateRoomInput,
  CreateBedReservationInput,
  ListReservationsQuery,
  CreateBedTariffInput,
  CreateRoomInput,
  CreateWardInput,
  ListBedsQuery,
  UpdateBedInput,
  UpdateBedStatusInput,
  UpdateWardInput,
} from '../types';

export const bedsKeys = {
  all: ['beds'] as const,
  board: (query?: ListBedsQuery) => ['beds', 'board', query] as const,
  wards: ['beds', 'wards'] as const,
  floors: ['beds', 'floors'] as const,
  tariffs: (bedType?: string) => ['beds', 'tariffs', bedType] as const,
  detail: (id: string) => ['beds', 'detail', id] as const,
  reservations: (query?: ListReservationsQuery) => ['beds', 'reservations', query] as const,
};

export function useBeds(query?: ListBedsQuery) {
  return useQuery({
    queryKey: bedsKeys.board(query),
    queryFn: () => bedsApi.listBeds(query),
    ...CACHE.live(POLL.board),
  });
}

// Counts for the board header and floor chips, from the server (every bed, whatever the filters).
export function useBedBoardSummary() {
  return useQuery({ queryKey: [...bedsKeys.all, 'summary'] as const, queryFn: () => bedsApi.boardSummary(), ...CACHE.live(POLL.board), refetchOnWindowFocus: false });
}

export function useBed(id: string) {
  return useQuery({
    queryKey: bedsKeys.detail(id),
    queryFn: () => bedsApi.getBed(id),
    enabled: Boolean(id),
  });
}

export function useWards() {
  return useQuery({
    queryKey: bedsKeys.wards,
    queryFn: () => bedsApi.listWards(),
  });
}

export function useFloors() {
  return useQuery({
    queryKey: bedsKeys.floors,
    queryFn: () => bedsApi.listFloors(),
  });
}

// Floors, wards and beds all change together on the board and pickers: refresh the whole module.
export function useCreateFloor() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (input: CreateBedFloorInput) => bedsApi.createFloor(input, idem.keyFor(input)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
    },
  });
}

export function useUpdateFloor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateBedFloorInput }) => bedsApi.updateFloor(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: bedsKeys.all }),
  });
}

export function useUpdateRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateRoomInput }) => bedsApi.updateRoom(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: bedsKeys.all }),
  });
}

export function useCreateBedsBulk() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (input: CreateBedsBulkInput) => bedsApi.createBedsBulk(input, idem.keyFor(input)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
    },
  });
}

export function useTariffs(bedType?: string) {
  return useQuery({
    queryKey: bedsKeys.tariffs(bedType),
    queryFn: () => bedsApi.listTariffs(bedType),
  });
}

export function useUpdateBedStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateBedStatusInput }) =>
      bedsApi.updateStatus(id, input),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
      queryClient.invalidateQueries({ queryKey: bedsKeys.detail(vars.id) });
    },
  });
}

export function useCreateWard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWardInput) => bedsApi.createWard(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
    },
  });
}

export function useUpdateWard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateWardInput }) =>
      bedsApi.updateWard(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
    },
  });
}

export function useCreateRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoomInput) => bedsApi.createRoom(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.wards });
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
    },
  });
}

export function useCreateBed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBedInput) => bedsApi.createBed(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
      queryClient.invalidateQueries({ queryKey: bedsKeys.wards });
    },
  });
}

export function useUpdateBed() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateBedInput }) =>
      bedsApi.updateBed(id, input),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
      queryClient.invalidateQueries({ queryKey: bedsKeys.detail(vars.id) });
    },
  });
}

export function useCreateTariff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBedTariffInput) => bedsApi.createTariff(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: bedsKeys.tariffs() });
    },
  });
}


export function useReservations(query: ListReservationsQuery) {
  return useQuery({
    queryKey: bedsKeys.reservations(query),
    queryFn: () => bedsApi.listReservations(query),
    placeholderData: keepPreviousData,
  });
}

// Reservations change the board (a held bed shows Reserved), so both are refreshed.
export function useReserveBed() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateBedReservationInput) => bedsApi.reserve(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: bedsKeys.all });
    },
  });
}

export function useReleaseReservation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, reason }: { id: string; version: number; reason: string | null }) => bedsApi.releaseReservation(id, { version, reason }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: bedsKeys.all }),
  });
}
