"use client";

import { useEffect, useState } from "react";

// False on the first render, true once the page has painted. Gates background polling (bell count,
// announcements) so it never competes with the page's own data on load.
export function useAfterPaint(delayMs = 300) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), delayMs);
    return () => clearTimeout(id);
  }, [delayMs]);
  return ready;
}
