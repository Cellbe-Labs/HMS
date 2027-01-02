import type { CSSProperties } from "react";

// Where a dropdown list or calendar popover goes, as fixed coordinates next to its control.
// Fixed positioning lets the popover escape a scrolling container (a Dialog's body, a card)
// that would otherwise clip it, so the whole list stays visible. Measure in an event or effect,
// never during render.
export interface FloatingPlacement {
  style: CSSProperties;
  side: "down" | "up";
}

// `position: fixed` is measured from the window, unless an ancestor has a transform or filter (an
// entrance animation, a centred dialog): then it is measured from that ancestor, and a list placed
// with window coordinates lands far from its box.
function fixedOrigin(anchor: HTMLElement) {
  for (let el = anchor.parentElement; el; el = el.parentElement) {
    const s = getComputedStyle(el);
    if ([s.transform, s.filter, s.perspective, s.backdropFilter].some((v) => v && v !== "none")) return el.getBoundingClientRect();
  }
  return null;
}

// `align: "end"` lines the popover's right edge up with the control's right edge, so a popover
// opened from an icon at the right of a field grows out from that icon, not from the far left.
function placeInWindow(
  anchor: HTMLElement,
  { gap = 4, wanted = 300, matchWidth = true, align = "start", width = 288, grow = false }: { gap?: number; wanted?: number; matchWidth?: boolean; align?: "start" | "end"; width?: number; grow?: boolean } = {},
): FloatingPlacement {
  const rect = anchor.getBoundingClientRect();
  // `grow`: the list is at least as wide as the control but may be wider, to fit its longest label. It grows
  // to the right from the control's left edge, or to the left from its right edge when the control is in the
  // right half of the screen, so it never runs off the page.
  if (grow) {
    const below = window.innerHeight - rect.bottom;
    const side = below < wanted && rect.top > below ? "up" : "down";
    const room = Math.max(120, (side === "down" ? below : rect.top) - gap - 8);
    const fromRight = rect.left + rect.width / 2 > window.innerWidth / 2;
    const style: CSSProperties = {
      position: "fixed",
      ...(fromRight ? { left: "auto", right: Math.max(8, window.innerWidth - rect.right) } : { left: Math.max(8, rect.left), right: "auto" }),
      minWidth: rect.width,
      maxHeight: room,
      ...(side === "down" ? { top: rect.bottom + gap } : { top: "auto", bottom: window.innerHeight - rect.top + gap }),
    };
    return { style, side };
  }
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

export function placeBelowOrAbove(anchor: HTMLElement, options: Parameters<typeof placeInWindow>[1] = {}): FloatingPlacement {
  const placed = placeInWindow(anchor, options);
  const origin = fixedOrigin(anchor);
  if (!origin) return placed;
  const style = { ...placed.style };
  if (typeof style.top === "number") style.top -= origin.top;
  if (typeof style.left === "number") style.left -= origin.left;
  if (typeof style.bottom === "number") style.bottom -= window.innerHeight - origin.bottom;
  if (typeof style.right === "number") style.right -= window.innerWidth - origin.right;
  return { ...placed, style };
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
