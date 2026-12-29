import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PICKER_PAGE_SIZE, useAsyncPicker } from "./use-async-picker";

describe("useAsyncPicker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stays closed until opened and debounces the search term", () => {
    const { result } = renderHook(() => useAsyncPicker(300));
    expect(result.current.opened).toBe(false);
    act(() => result.current.comboProps.onOpenChange(false));
    expect(result.current.opened).toBe(false);
    act(() => result.current.comboProps.onOpenChange(true));
    expect(result.current.opened).toBe(true);
    act(() => result.current.comboProps.onSearchChange(" ra "));
    expect(result.current.term).toBe("");
    act(() => vi.advanceTimersByTime(300));
    expect(result.current.term).toBe("ra");
  });

  it("uses a page size of 20", () => expect(PICKER_PAGE_SIZE).toBe(20));
});
