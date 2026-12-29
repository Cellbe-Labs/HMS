"use client";

import { useEffect, useState, type RefCallback } from "react";

// True once the element has scrolled into view (and stays true), so below-the-fold data is
// fetched only when someone gets there. Set up in an effect, so it is safe on the server.
// Without IntersectionObserver (old browsers, jsdom) it reports true at once.
//   const { ref, inView } = useInView();  <section ref={ref}>...</section>  useThing({ enabled: inView })
export function useInView(rootMargin = "200px"): { ref: RefCallback<Element>; inView: boolean } {
  const [node, setNode] = useState<Element | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (inView || !node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, inView, rootMargin]);
  // Without IntersectionObserver the element counts as in view straight away.
  const ref: RefCallback<Element> = (el) => {
    if (el && typeof IntersectionObserver === "undefined") setInView(true);
    setNode(el);
  };
  return { ref, inView };
}
