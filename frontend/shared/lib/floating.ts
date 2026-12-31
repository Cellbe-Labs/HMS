import type { CSSProperties } from "react";

// Where a dropdown list or calendar popover goes, as fixed coordinates next to its control.
// Fixed positioning lets the popover escape a scrolling container (a Dialog's body, a card)
// that would otherwise clip it, so the whole list stays visible. Measure in an event or effect,
// never during render.
export interface FloatingPlacement {
  style: CSSProperties;
  side: "down" | "up";
}

// `align: "end"` lines the popover's right edge up with the control's right edge, so a popover
// opened from an icon at the right of a field grows out from that icon, not from the far left.
export function placeBelowOrAbove(
  anchor: HTMLElement,
  { gap = 4, wanted = 300, matchWidth = true, align = "start", width = 288 }: { gap?: number; wanted?: number; matchWidth?: boolean; align?: "start" | "end"; width?: number } = {},
): FloatingPlacement {
  const rect = anchor.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom;
  const side = below < wanted && rect.top > below ? "up" : "down";
  const room = Math.max(120, (side === "down" ? below : rect.top) - gap - 8);
  const popWidth = matchWidth ? rect.width : width;
  const wantedLeft = align === "end" ? rect.right - popWidth : rect.left;
  const style: CSSProperties = {
    position: "fixed",
    // A list styled with `inset-x-0` would otherwise keep right: 0 and stretch to the screen edge.
    right: "auto",
    ...(matchWidth ? { width: rect.width } : {}),
    left: Math.max(8, Math.min(wantedLeft, window.innerWidth - 8 - popWidth)),
    maxHeight: room,
    ...(matchWidth ? { minWidth: rect.width } : {}),
    // Opening upward must clear `top` too: a popover's own `top-full` class would otherwise pin it
    // to the bottom edge of the screen, squashed and out of sight.
    ...(side === "down" ? { top: rect.bottom + gap } : { top: "auto", bottom: window.innerHeight - rect.top + gap }),
  };
  return { style, side };
}

// Re-place while open: any scroll (a dialog body, the page) or a resize moves the control.
export function followAnchor(update: () => void) {
  window.addEventListener("scroll", update, true);
  window.addEventListener("resize", update);
  return () => {
    window.removeEventListener("scroll", update, true);
    window.removeEventListener("resize", update);
  };
}
