import type { PantryCategory, PantryDietTag, PantryItem } from "./types";

// Same reading as the API (diet/pantry.service.ts): only food and drink the patient eats are
// checked; drinks count as soft and liquid, liquid counts as soft. The API decides; this only
// warns early.
export const eatenByPatient = (category: PantryCategory) => category === "FOOD" || category === "BEVERAGE";

export function missingTags(item: Pick<PantryItem, "category" | "dietTags">, needs: PantryDietTag[]): PantryDietTag[] {
  if (!eatenByPatient(item.category)) return [];
  const has = new Set<PantryDietTag>(item.dietTags);
  if (item.category === "BEVERAGE") has.add("SOFT").add("LIQUID");
  if (has.has("LIQUID")) has.add("SOFT");
  return needs.filter((n) => !has.has(n));
}
