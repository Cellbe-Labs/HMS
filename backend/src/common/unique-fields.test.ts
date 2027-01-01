import { describe, expect, it } from 'vitest';
import { uniqueFields } from './error-handler.ts';

describe('uniqueFields', () => {
  it('reads the columns from meta.target', () => {
    expect(uniqueFields({ target: ['branch_id', 'code'] })).toEqual(['branch_id', 'code']);
  });
  it('falls back to the index name the pg adapter reports', () => {
    const meta = { driverAdapterError: { cause: { constraint: { index: 'settings_department_branch_id_code_key' } } } };
    expect(uniqueFields(meta)).toEqual(['settings_department_branch_id_code_key']);
  });
  it('is null when nothing names the constraint', () => {
    expect(uniqueFields(undefined)).toBeNull();
  });
});
