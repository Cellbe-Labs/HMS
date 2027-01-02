"use client";

import { useCallback, useSyncExternalStore } from "react";

const CHANGED = "app:tab-changed";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

// The chosen tab lives in the address (?tab=), so a refresh, a shared link and coming back from
// another page all land on it. Switching replaces the history entry: Back leaves the page.
// An unknown or missing value gives `fallback`. Only one tab set per page can use one `param`.
export function useTabParam<K extends string>(fallback: K, keys: readonly K[], param = "tab"): [K, (next: K) => void] {
  const asked = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get(param),
    () => null,
  );
  const setTab = useCallback(
    (next: K) => {
      const url = new URL(window.location.href);
      url.searchParams.set(param, next);
      window.history.replaceState(null, "", url);
      window.dispatchEvent(new Event(CHANGED));
    },
    [param],
  );
  return [keys.includes(asked as K) ? (asked as K) : fallback, setTab];
}
