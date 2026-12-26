"use client";

import { ArrowLeft } from "lucide-react";
import { Suspense } from "react";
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
// The pathname is only known at request time on dynamic routes, so it streams in under Suspense.
type ExceptOnProps = { paths: string[]; fallback?: string; className?: string };

export function BackButtonExceptOn(props: ExceptOnProps) {
  return (
    <Suspense fallback={null}>
      <BackButtonUnlessOn {...props} />
    </Suspense>
  );
}

function BackButtonUnlessOn({ paths, ...props }: ExceptOnProps) {
  const pathname = usePathname();
  return paths.includes(pathname) ? null : <BackButton {...props} />;
}
