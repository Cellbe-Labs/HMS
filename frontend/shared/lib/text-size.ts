import { TEXT_SIZE_STORAGE_KEY } from "./theme-boot";

export type TextSize = "small" | "normal" | "large";

// Sets data-text-size on <html> (globals.css turns it into a zoom) and remembers it in this
// browser so the next page load has it before first paint.
export function applyTextSize(size: TextSize) {
  if (size === "normal") delete document.documentElement.dataset.textSize;
  else document.documentElement.dataset.textSize = size;
  try {
    if (size === "normal") localStorage.removeItem(TEXT_SIZE_STORAGE_KEY);
    else localStorage.setItem(TEXT_SIZE_STORAGE_KEY, size);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}
