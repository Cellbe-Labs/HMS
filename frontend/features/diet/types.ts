// Diet API response types, written to match backend/openapi.yaml (Diet schemas).

export const DIET_MEALS = ["BREAKFAST", "LUNCH", "SNACKS", "DINNER"] as const;
export type DietMeal = (typeof DIET_MEALS)[number];
export const DIET_TEXTURES = ["NORMAL", "SOFT", "MINCED", "PUREED", "LIQUID"] as const;
export type DietTexture = (typeof DIET_TEXTURES)[number];

export const MEAL_LABELS: Record<DietMeal, string> = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Snacks", DINNER: "Dinner" };
export const TEXTURE_LABELS: Record<DietTexture, string> = { NORMAL: "Normal", SOFT: "Soft", MINCED: "Minced", PUREED: "Pureed", LIQUID: "Liquid" };

export interface DietType {
  id: string;
  name: string;
  description: string | null;
  dailyChargeMinor: number | null;
  serviceId: string | null;
  isActive: boolean;
  version: number;
}

export interface DietOrder {
  id: string;
  admissionId: string;
  patientId: string;
  dietType: { id: string; name: string };
  texture: DietTexture;
  restrictions: string | null;
  meals: DietMeal[];
  startAt: string;
  endAt: string | null;
  notes: string | null;
  status: "ACTIVE" | "SUPERSEDED" | "STOPPED";
  inForce: boolean;
  orderedBy: { id: string; name: string | null };
  endedAt: string | null;
  endReason: string | null;
  createdAt: string;
  version: number;
}

export interface AdmissionDiet {
  admission: { id: string; admissionNumber: string; patientId: string; status: "ADMITTED" | "DISCHARGED"; wardName: string; bedCode: string };
  allergies: string[];
  orders: DietOrder[];
}

export interface DietServing {
  orderId: string;
  admissionId: string;
  meal: DietMeal;
  date: string;
  servedAt: string;
  servedByName: string | null;
}

export interface KitchenEntry {
  orderId: string;
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  mrn: string;
  wardName: string;
  bedCode: string;
  dietType: { id: string; name: string };
  texture: DietTexture;
  restrictions: string | null;
  notes: string | null;
  allergies: string[];
  meals: { meal: DietMeal; servedAt: string | null; servedByName: string | null }[];
}

export interface KitchenList {
  date: string;
  entries: KitchenEntry[];
  counts: { meal: DietMeal; wardName: string; dietTypeId: string; dietTypeName: string; count: number }[];
}

export interface DietTypesQuery {
  page: number;
  pageSize: number;
  search?: string;
  sort?: string;
  includeInactive?: "true";
}

// ---- Pantry ----

export const PANTRY_CATEGORIES = ["FOOD", "BEVERAGE", "ATTENDANT_MEAL", "TOILETRY", "OTHER"] as const;
export type PantryCategory = (typeof PANTRY_CATEGORIES)[number];
export const PANTRY_CATEGORY_LABELS: Record<PantryCategory, string> = { FOOD: "Food", BEVERAGE: "Drink", ATTENDANT_MEAL: "Attendant meal", TOILETRY: "Toiletry", OTHER: "Other" };
export const PANTRY_DIET_TAGS = ["SUGAR_FREE", "SOFT", "LIQUID", "LOW_SALT", "LOW_FAT", "HIGH_PROTEIN"] as const;
export type PantryDietTag = (typeof PANTRY_DIET_TAGS)[number];
export const PANTRY_TAG_LABELS: Record<PantryDietTag, string> = { SUGAR_FREE: "Sugar free", SOFT: "Soft", LIQUID: "Liquid", LOW_SALT: "Low salt", LOW_FAT: "Low fat", HIGH_PROTEIN: "High protein" };
export const PANTRY_ORDER_STATUSES = ["PLACED", "PREPARING", "DELIVERED", "CANCELLED"] as const;
export type PantryOrderStatus = (typeof PANTRY_ORDER_STATUSES)[number];
export const PANTRY_STATUS_LABELS: Record<PantryOrderStatus, string> = { PLACED: "Placed", PREPARING: "Preparing", DELIVERED: "Delivered", CANCELLED: "Cancelled" };
export type PantryOrderFor = "PATIENT" | "ATTENDANT";

export interface PantryItem {
  id: string;
  code: string;
  name: string;
  category: PantryCategory;
  priceMinor: number;
  taxName: string | null;
  taxRateBasisPoints: number;
  serviceId: string | null;
  isVeg: boolean;
  dietTags: PantryDietTag[];
  isAvailable: boolean;
  version: number;
}

export interface PantryAdmittedPatient {
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  mrn: string;
  wardName: string;
  bedCode: string;
}

export interface PantryOrderContext {
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  mrn: string;
  admitted: boolean;
  wardName: string;
  bedCode: string;
  allergies: string[];
  diet: { dietName: string; nilByMouth: boolean; needs: PantryDietTag[] } | null;
}

export interface PantryOrderLine {
  id: string;
  itemId: string;
  code: string;
  name: string;
  category: PantryCategory;
  quantity: number;
  unitPriceMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export interface PantryOrder {
  id: string;
  orderNumber: string | null;
  admissionId: string;
  patientId: string;
  patientName: string;
  mrn: string;
  allergies: string[];
  wardName: string;
  bedCode: string;
  orderedFor: PantryOrderFor;
  notes: string | null;
  status: PantryOrderStatus;
  lines: PantryOrderLine[];
  totalMinor: number;
  dietOverrideReason: string | null;
  placedBy: { id: string; name: string | null };
  placedAt: string;
  preparingAt: string | null;
  deliveredAt: string | null;
  deliveredByName: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  billId: string | null;
  chargeNote: string | null;
  version: number;
}

export interface PantryItemsQuery {
  page: number;
  pageSize: number;
  search?: string;
  sort?: string;
  category?: PantryCategory;
  includeUnavailable?: "true";
}

export interface PantryOrdersQuery {
  page: number;
  pageSize: number;
  search?: string;
  sort?: string;
  status?: PantryOrderStatus | "OPEN";
  admissionId?: string;
}
