import { apiRequest, type Page } from "@/shared/lib/api-client";
import type { AdmissionDiet, DietMeal, DietOrder, DietServing, DietTexture, DietType, DietTypesQuery, KitchenList, PantryCategory, PantryDietTag, PantryItem, PantryItemsQuery, PantryOrder, PantryOrderContext, PantryOrderFor, PantryOrdersQuery, PantryAdmittedPatient } from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;

export interface DietTypeBody {
  name: string;
  description: string | null;
  dailyChargeMinor: number | null;
  serviceId: string | null;
}

export interface DietOrderBody {
  dietTypeId: string;
  texture: DietTexture;
  restrictions: string | null;
  meals: DietMeal[];
  startAt: string | null;
  endAt: string | null;
  notes: string | null;
}

export const dietApi = {
  listTypes: (query: DietTypesQuery) => apiRequest<Page<DietType>>("/diet/types", { query: { ...query } }),
  createType: (body: DietTypeBody, idempotencyKey?: string) => apiRequest<{ data: DietType }>("/diet/types", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateType: (id: string, body: DietTypeBody & { version: number; isActive: boolean }) =>
    apiRequest<{ data: DietType }>(`/diet/types/${id}`, { method: "PATCH", body }).then(unwrap),

  admissionDiet: (admissionId: string) => apiRequest<{ data: AdmissionDiet }>(`/diet/admissions/${admissionId}`).then(unwrap),
  createOrder: (admissionId: string, body: DietOrderBody, idempotencyKey?: string) =>
    apiRequest<{ data: DietOrder }>(`/diet/admissions/${admissionId}/orders`, { method: "POST", body, idempotencyKey }).then(unwrap),
  stopOrder: (id: string, version: number, reason: string) => apiRequest<{ data: DietOrder }>(`/diet/orders/${id}/stop`, { method: "POST", body: { version, reason } }).then(unwrap),

  kitchen: (date?: string) => apiRequest<{ data: KitchenList }>("/diet/kitchen", { query: date ? { date } : {} }).then(unwrap),
  markServed: (body: { orderId: string; meal: DietMeal; date: string }, idempotencyKey?: string) =>
    apiRequest<{ data: DietServing }>("/diet/kitchen/served", { method: "POST", body, idempotencyKey }).then(unwrap),
};

// ---- Pantry ----

export interface PantryItemBody {
  code: string;
  name: string;
  category: PantryCategory;
  priceMinor: number;
  taxName: string | null;
  taxRateBasisPoints: number;
  serviceId: string | null;
  isVeg: boolean;
  dietTags: PantryDietTag[];
}

export interface PantryOrderBody {
  orderedFor: PantryOrderFor;
  lines: { itemId: string; quantity: number }[];
  notes: string | null;
  dietOverride: boolean;
  dietOverrideReason: string | null;
}

export const pantryApi = {
  listItems: (query: PantryItemsQuery) => apiRequest<Page<PantryItem>>("/diet/pantry/items", { query: { ...query } }),
  createItem: (body: PantryItemBody, idempotencyKey?: string) => apiRequest<{ data: PantryItem }>("/diet/pantry/items", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateItem: (id: string, body: PantryItemBody & { version: number; isAvailable: boolean }) =>
    apiRequest<{ data: PantryItem }>(`/diet/pantry/items/${id}`, { method: "PATCH", body }).then(unwrap),

  admitted: (query: { page: number; pageSize: number; search?: string }) => apiRequest<Page<PantryAdmittedPatient>>("/diet/pantry/admitted", { query: { ...query } }),
  orderContext: (admissionId: string) => apiRequest<{ data: PantryOrderContext }>(`/diet/pantry/admissions/${admissionId}`).then(unwrap),
  placeOrder: (admissionId: string, body: PantryOrderBody, idempotencyKey?: string) =>
    apiRequest<{ data: PantryOrder }>(`/diet/pantry/admissions/${admissionId}/orders`, { method: "POST", body, idempotencyKey }).then(unwrap),

  listOrders: (query: PantryOrdersQuery) => apiRequest<Page<PantryOrder>>("/diet/pantry/orders", { query: { ...query } }),
  startPreparing: (id: string, version: number) => apiRequest<{ data: PantryOrder }>(`/diet/pantry/orders/${id}/preparing`, { method: "POST", body: { version } }).then(unwrap),
  deliver: (id: string, version: number) => apiRequest<{ data: PantryOrder }>(`/diet/pantry/orders/${id}/delivered`, { method: "POST", body: { version } }).then(unwrap),
  cancel: (id: string, version: number, reason: string) => apiRequest<{ data: PantryOrder }>(`/diet/pantry/orders/${id}/cancel`, { method: "POST", body: { version, reason } }).then(unwrap),
};
