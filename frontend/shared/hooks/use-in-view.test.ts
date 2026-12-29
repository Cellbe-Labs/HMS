import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useInView } from "./use-in-view";

describe("useInView", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns true once the element intersects, and stays true", () => {
    let callback: (entries: { isIntersecting: boolean }[]) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: typeof callback) {
          callback = cb;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const { result } = renderHook(() => useInView());
    act(() => result.current.ref(document.createElement("div")));
    expect(result.current.inView).toBe(false);
    act(() => callback([{ isIntersecting: false }]));
    expect(result.current.inView).toBe(false);
    act(() => callback([{ isIntersecting: true }]));
    expect(result.current.inView).toBe(true);
    expect(disconnect).toHaveBeenCalled();
  });

  it("reports true at once without IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { result } = renderHook(() => useInView());
    act(() => result.current.ref(document.createElement("div")));
    expect(result.current.inView).toBe(true);
  });
});
