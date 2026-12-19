// Test data for the diet feature's tests, shaped like the API's responses.
import type { DietType, PantryItem, PantryOrder, PantryOrderContext } from "./types";

export function dietType(overrides: Partial<DietType> = {}): DietType {
  return { id: "type-1", name: "Diabetic", description: "No added sugar", dailyChargeMinor: 15000, serviceId: null, isActive: true, version: 3, ...overrides };
}

export function pantryItem(overrides: Partial<PantryItem> = {}): PantryItem {
  return { id: "item-tea", code: "TEA", name: "Tea", category: "BEVERAGE", priceMinor: 2000, taxName: "GST 5%", taxRateBasisPoints: 500, serviceId: null, isVeg: true, dietTags: [], isAvailable: true, version: 1, ...overrides };
}

export function pantryContext(overrides: Partial<PantryOrderContext> = {}): PantryOrderContext {
  return { admissionId: "adm-1", admissionNumber: "IP-1", patientId: "patient-1", patientName: "Asha Rao", mrn: "MRN-1", admitted: true, wardName: "Ward A", bedCode: "A-1", allergies: ["Peanuts"], diet: null, ...overrides };
}

export function pantryOrder(overrides: Partial<PantryOrder> = {}): PantryOrder {
  return {
    id: "po-1", orderNumber: "PAN-000001", admissionId: "adm-1", patientId: "patient-1", patientName: "Asha Rao", mrn: "MRN-1", allergies: [], wardName: "Ward A", bedCode: "A-1",
    orderedFor: "PATIENT", notes: null, status: "PLACED", lines: [], totalMinor: 4200, dietOverrideReason: null, placedBy: { id: "u1", name: "Asha Rao" }, placedAt: "2026-12-06T04:00:00.000Z",
    preparingAt: null, deliveredAt: null, deliveredByName: null, cancelledAt: null, cancelReason: null, billId: null, chargeNote: null, version: 1, ...overrides,
  };
}
