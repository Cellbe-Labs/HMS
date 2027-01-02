import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTabParam } from "./use-tab-param";

describe("useTabParam", () => {
  it("reads the tab from the address and writes it back", () => {
    window.history.replaceState(null, "", "/x?tab=b");
    const { result } = renderHook(() => useTabParam("a", ["a", "b", "c"]));
    expect(result.current[0]).toBe("b");
    act(() => result.current[1]("c"));
    expect(result.current[0]).toBe("c");
    expect(window.location.search).toBe("?tab=c");
  });

  it("falls back when the address names no known tab", () => {
    window.history.replaceState(null, "", "/x?tab=nope");
    expect(renderHook(() => useTabParam("a", ["a", "b"])).result.current[0]).toBe("a");
  });
});
