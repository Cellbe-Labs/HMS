import { afterEach, describe, expect, it, vi } from "vitest";
import { GeolocationError, getCurrentPosition } from "./geolocation";

function mockGeolocation(impl: Geolocation["getCurrentPosition"]) {
  const getCurrent = vi.fn(impl);
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: getCurrent } });
  return getCurrent;
}

afterEach(() => {
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
});

describe("getCurrentPosition", () => {
  it("resolves the position and accuracy, asking for a fresh high-accuracy fix", async () => {
    const spy = mockGeolocation((ok) => ok({ coords: { latitude: 18.52, longitude: 73.85, accuracy: 12 } } as GeolocationPosition));
    await expect(getCurrentPosition()).resolves.toEqual({ latitude: 18.52, longitude: 73.85, accuracyMeters: 12 });
    expect(spy.mock.calls[0]![2]).toEqual({ enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  });

  it.each([
    [1, "denied", /Allow location access to check in/],
    [2, "unavailable", /could not be found/],
    [3, "timeout", /took too long/],
  ])("maps error code %s to %s with a plain message", async (code, reason, message) => {
    mockGeolocation((_ok, fail) => fail!({ code } as GeolocationPositionError));
    const error = await getCurrentPosition().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GeolocationError);
    expect(error).toMatchObject({ reason, message: expect.stringMatching(message) });
  });

  it("refuses when the browser has no geolocation", async () => {
    await expect(getCurrentPosition()).rejects.toMatchObject({ reason: "unsupported" });
  });
});
