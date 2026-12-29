import { describe, expect, it } from 'vitest';
import { assertNoForbiddenKeys, forbiddenKeys } from './response-keys.ts';

describe('forbiddenKeys', () => {
  it('passes clean responses', () => {
    expect(forbiddenKeys({ data: [{ id: 'a', fullName: 'x', roles: [{ id: 'r' }] }] })).toEqual([]);
  });
  it('finds forbidden keys at any depth', () => {
    expect(forbiddenKeys({ data: [{ nested: { hospitalId: 'h', createdBy: 'u' } }], passwordHash: 'x' })).toEqual(['$.data[0].nested.hospitalId', '$.data[0].nested.createdBy', '$.passwordHash']);
  });
  it('flags keys ending in Encrypted or Hash', () => {
    expect(forbiddenKeys({ idProofEncrypted: 'x', idProofHash: 'y', hashing: 1 })).toEqual(['$.idProofEncrypted', '$.idProofHash']);
  });
  it('allows documented routes only', () => {
    expect(forbiddenKeys({ hospitalId: 'h' }, 'GET /sysadmin/hospitals')).toEqual([]);
    expect(forbiddenKeys({ hospitalId: 'h' }, 'GET /patients')).toEqual(['$.hospitalId']);
  });
  it('assertNoForbiddenKeys throws with route and keys', () => {
    expect(() => assertNoForbiddenKeys('GET', '/users', { branchId: 'b' })).toThrow('GET /users leaks internal keys: $.branchId');
  });
});
