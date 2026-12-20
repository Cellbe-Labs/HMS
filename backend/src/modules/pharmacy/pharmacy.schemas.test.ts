import { describe, expect, it } from 'vitest';
import {
  createAdjustmentBody,
  createMedicineBody,
  createPurchaseBody,
  createReturnBody,
  createSaleBody,
  creditSupplierReturnBody,
  dispenseIndentBody,
  dispensePrescriptionBody,
  listMedicinesQuery,
} from './pharmacy.schemas.ts';

const id = '00000000-0000-4000-8000-000000000001';
const line = { medicineId: id, batchNumber: 'B1', expiryDate: '2027-01-01', quantity: 1, unitCostMinor: 100 };
const many = <T>(n: number, item: T) => Array.from({ length: n }, () => item);

describe('pharmacy schemas: bounds', () => {
  it('caps the lines on a purchase, dispense, sale, return and indent dispense at 100', () => {
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: many(100, line) }).success).toBe(true);
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: many(101, line) }).success).toBe(false);
    const item = { medicineId: id, batchId: id, quantity: 1 };
    expect(dispensePrescriptionBody.safeParse({ visitId: id, patientId: id, items: many(101, item) }).success).toBe(false);
    expect(createSaleBody.safeParse({ items: many(101, item) }).success).toBe(false);
    expect(createReturnBody.safeParse({ saleId: id, reason: 'Wrong', items: many(101, item) }).success).toBe(false);
    expect(dispenseIndentBody.safeParse({ version: 1, items: many(101, { indentLineId: id, quantity: 1 }) }).success).toBe(false);
  });

  it('caps money at 1,00,00,000 rupees in paise', () => {
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: [{ ...line, unitCostMinor: 1_000_000_000 }] }).success).toBe(true);
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: [{ ...line, unitCostMinor: 1_000_000_001 }] }).success).toBe(false);
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: [{ ...line, mrpMinor: 1_000_000_001 }] }).success).toBe(false);
    expect(creditSupplierReturnBody.safeParse({ version: 1, creditAmountMinor: 1_000_000_001 }).success).toBe(false);
    const medicine = { code: 'PCM', name: 'Paracetamol', form: 'Tablet', priceMinor: 1_000_000_001 };
    expect(createMedicineBody.safeParse(medicine).success).toBe(false);
  });

  it('caps a quantity at 100,000', () => {
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: [{ ...line, quantity: 100_000 }] }).success).toBe(true);
    expect(createPurchaseBody.safeParse({ supplierId: id, lines: [{ ...line, quantity: 100_001 }] }).success).toBe(false);
    expect(createSaleBody.safeParse({ items: [{ medicineId: id, batchId: id, quantity: 100_001 }] }).success).toBe(false);
  });

  it('keeps an adjustment within -100,000..100,000 and not 0, except a count of an empty shelf', () => {
    const adj = { medicineId: id, kind: 'ADD', reason: 'Found' };
    expect(createAdjustmentBody.safeParse({ ...adj, quantityChange: 100_001 }).success).toBe(false);
    expect(createAdjustmentBody.safeParse({ ...adj, kind: 'REMOVE', quantityChange: -100_001 }).success).toBe(false);
    expect(createAdjustmentBody.safeParse({ ...adj, quantityChange: 0 }).success).toBe(false);
    expect(createAdjustmentBody.safeParse({ ...adj, kind: 'COUNT', quantityChange: 0 }).success).toBe(true);
    expect(createAdjustmentBody.safeParse({ ...adj, quantityChange: 5 }).success).toBe(true);
  });

  it('caps the category filter at 200 characters', () => {
    expect(listMedicinesQuery.safeParse({ category: 'x'.repeat(201) }).success).toBe(false);
  });
});
