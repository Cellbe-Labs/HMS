// The device's current position from the browser's Geolocation API, as a promise. Used where
// the API needs to know where something was done from (GPS-checked staff check-in).

export interface Position {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

export type GeolocationErrorReason = "unsupported" | "denied" | "unavailable" | "timeout";

const MESSAGES: Record<GeolocationErrorReason, string> = {
  unsupported: "This browser cannot share your location. Use a phone or browser with location services.",
  denied: "Allow location access to check in. Turn it on for this site in your browser settings, then try again.",
  unavailable: "Your location could not be found. Turn on GPS or location services, then try again.",
  timeout: "Finding your location took too long. Move near a window or turn on GPS, then try again.",
};

export class GeolocationError extends Error {
  readonly reason: GeolocationErrorReason;
  constructor(reason: GeolocationErrorReason) {
    super(MESSAGES[reason]);
    this.name = "GeolocationError";
    this.reason = reason;
  }
}

export const GEOLOCATION_TIMEOUT_MS = 15_000;

// Asks for a fresh, high-accuracy fix. Rejects with a GeolocationError whose message is ready to show.
export function getCurrentPosition(timeoutMs = GEOLOCATION_TIMEOUT_MS): Promise<Position> {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator === "undefined" ? undefined : navigator.geolocation;
    if (!geo) return reject(new GeolocationError("unsupported"));
    geo.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyMeters: p.coords.accuracy }),
      (e) => reject(new GeolocationError(e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable")),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}
