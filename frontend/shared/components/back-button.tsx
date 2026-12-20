"use client";

import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

// Goes to the previous page, or to `fallback` when this tab has no history. Arrow only on screen;
// "Back" is its accessible name and tooltip.
export function BackButton({ fallback = "/", className = "" }: { fallback?: string; className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Back"
      title="Back"
      className={`grid size-9 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-ink print:hidden ${className}`}
      onClick={() => (window.history.length > 1 ? router.back() : router.push(fallback))}
    >
      <ArrowLeft size={20} aria-hidden />
    </button>
  );
}

// For layouts: hidden on the first page of an area, where there is nowhere to go back to.
export function BackButtonExceptOn({ paths, ...props }: { paths: string[]; fallback?: string; className?: string }) {
  const pathname = usePathname();
  return paths.includes(pathname) ? null : <BackButton {...props} />;
}
