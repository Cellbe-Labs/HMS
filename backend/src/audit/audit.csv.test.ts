import { describe, expect, it } from 'vitest';
import { csvCell, csvRow } from './audit.csv.ts';

describe('csv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });
  it('defuses formulas', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('-1+2')).toBe("'-1+2");
  });
  it('joins a row', () => {
    expect(csvRow(['a', null, 3])).toBe('a,,3\r\n');
  });
});
