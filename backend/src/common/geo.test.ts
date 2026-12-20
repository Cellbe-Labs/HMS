import { describe, expect, it } from 'vitest';
import { distanceMeters, formatDistance } from './geo.ts';

describe('distanceMeters', () => {
  it('is zero for the same point', () => {
    expect(distanceMeters({ latitude: 28.6139, longitude: 77.209 }, { latitude: 28.6139, longitude: 77.209 })).toBe(0);
  });

  it('measures Delhi to Mumbai at about 1,150 km', () => {
    const d = distanceMeters({ latitude: 28.6139, longitude: 77.209 }, { latitude: 19.076, longitude: 72.8777 });
    expect(d / 1000).toBeGreaterThan(1140);
    expect(d / 1000).toBeLessThan(1160);
  });

  it('measures a short hop of about 111 m per 0.001 degree of latitude', () => {
    const d = distanceMeters({ latitude: 12.9716, longitude: 77.5946 }, { latitude: 12.9726, longitude: 77.5946 });
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
  });

  it('is symmetric', () => {
    const a = { latitude: 22.5726, longitude: 88.3639 };
    const b = { latitude: 22.58, longitude: 88.37 };
    expect(distanceMeters(a, b)).toBeCloseTo(distanceMeters(b, a), 6);
  });
});

describe('formatDistance', () => {
  it.each([
    [42.4, '42 m'],
    [999.4, '999 m'],
    [1000, '1.0 km'],
    [1234, '1.2 km'],
  ])('%s -> %s', (meters, text) => expect(formatDistance(meters)).toBe(text));
});
