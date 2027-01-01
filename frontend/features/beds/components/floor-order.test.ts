import { describe, expect, it } from 'vitest';
import { compareFloorNames } from './bed-picker';

describe('compareFloorNames', () => {
  it('orders floors in building order, basement first, unknown names last', () => {
    const names = ['Fifth', 'Zeta wing', 'Second', 'Ground', 'Fourth', 'Alpha wing', 'First', 'Basement', 'Third'];
    expect([...names].sort(compareFloorNames)).toEqual(['Basement', 'Ground', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Alpha wing', 'Zeta wing']);
  });
  it('understands "Ground floor" and "1st floor"', () => {
    expect(['2nd floor', '1st floor', 'Ground floor'].sort(compareFloorNames)).toEqual(['Ground floor', '1st floor', '2nd floor']);
  });
});
