import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCtx } from '../../test/context.ts';
import { mockDbModule, tx } from '../../test/mock-db.ts';

vi.mock('../../database/client.ts', () => mockDbModule());
vi.mock('../../audit/index.ts', () => ({ auditService: { record: vi.fn() }, diffChanges: vi.fn(() => null) }));
vi.mock('../../common/events.ts', () => ({ publish: vi.fn() }));
vi.mock('../auth/index.ts', () => ({ usersService: { names: vi.fn(async () => new Map([['user-1', 'A User']])) } }));
// A visit's doctorId is a staff id (as OPD stores it), so doctor names come from staff.
vi.mock('../staff/index.ts', () => ({ staffService: { names: vi.fn(async () => new Map([['doc-1', 'Dr Doctor']])), pharmacistFor: vi.fn(async () => null) } }));
vi.mock('../patients/index.ts', () => ({
  patientsService: {
    brief: vi.fn(async (_ctx: unknown, id: string) => ({ id, mrn: 'MRN-1', fullName: 'Patient Name' })),
    briefs: vi.fn(async () => new Map([['patient-1', { id: 'patient-1', mrn: 'MRN-1', fullName: 'Patient Name' }]])),
    allergies: vi.fn(async () => []),
  },
}));
vi.mock('../inventory/index.ts', () => ({
  inventoryService: {
    findSupplier: vi.fn(async (_hId: string, id: string) => (id === 'supp-1' ? { id: 'supp-1', name: 'Med Corp', isActive: true } : null)),
  },
}));
vi.mock('../settings/index.ts', () => ({
  settingsService: {
    nextId: vi.fn(async (_ctx: unknown, seq: string) => `${seq.toUpperCase()}-0001`),
    getHospitalSummary: vi.fn(async () => ({ timezone: 'Asia/Kolkata', drugLicenceNumber: null })),
  },
}));
vi.mock('../billing/index.ts', () => ({
  billingService: {
    createSaleBill: vi.fn(async () => 'bill-1'),
    billNumber: vi.fn(async () => 'BILL-0001'),
    changeRunningBill: vi.fn(async () => true),
    isRunningBill: vi.fn(async () => false),
  },
}));
vi.mock('../ipd/index.ts', () => ({
  ipdService: {
    runningBillFor: vi.fn(async () => null),
    admissionBrief: vi.fn(async () => ({ id: 'adm-1', admissionNumber: 'IPD-1', patientId: 'patient-1', billId: 'run-bill-1', status: 'ADMITTED', wardName: 'Ward A', bedCode: 'A-01' })),
  },
}));
vi.mock('../opd/index.ts', () => ({
  opdService: {
    findCompletedVisit: vi.fn(),
    listCompletedPrescriptions: vi.fn(),
  },
}));

// The safety checks and the counter's payments and settings have their own tests; here they let the sale through.
vi.mock('./pharmacy.safety.service.ts', () => ({
  safetyService: {
    assertSafe: vi.fn(async () => []),
    afterSale: vi.fn(async () => undefined),
    assertExternalUsable: vi.fn(async () => undefined),
  },
}));
vi.mock('./pharmacy.counter.repository.ts', () => ({
  counterRepository: {
    paymentsOfSale: vi.fn(async () => []),
    createPayments: vi.fn(async () => undefined),
    findSettings: vi.fn(async () => null),
  },
}));
vi.mock('./pharmacy.counter.service.ts', async (orig) => ({
  ...(await orig<typeof import('./pharmacy.counter.service.ts')>()),
  counterService: { getCounterSettings: vi.fn(async () => ({ maxDiscountPercent: 10, invoiceTerms: null })) },
}));

vi.mock('./pharmacy.procurement.repository.ts', () => ({ procurementRepository: { batchesOfPurchase: vi.fn(async () => [{ id: 'batch-1', medicineId: 'med-1', batchNumber: 'B1' }]) } }));
vi.mock('./pharmacy.pricing.repository.ts', () => ({
  pricingRepository: {
    activeSchemesFor: vi.fn(async () => []),
    findPriceList: vi.fn(async () => null),
    priceListItemsFor: vi.fn(async () => []),
    findMedicineByBarcode: vi.fn(async () => null),
    createPriceChanges: vi.fn(async () => undefined),
    findMedicinesByCodes: vi.fn(async () => []),
    findMedicinesByBarcodes: vi.fn(async () => []),
    createMedicines: vi.fn(async (rows: unknown[]) => rows.length),
  },
}));
vi.mock('./pharmacy.repository.ts', () => ({
  pharmacyRepository: {
    counterSalesTotals: vi.fn(),
    supplierTotals: vi.fn(),
    listMedicines: vi.fn(),
    findMedicineById: vi.fn(),
    findMedicineByCode: vi.fn(),
    findMedicineByCodeOrName: vi.fn(async () => null),
    findMedicinesByIds: vi.fn(),
    createMedicine: vi.fn(),
    updateMedicine: vi.fn(),
    listBatches: vi.fn(),
    findBatchById: vi.fn(),
    createBatch: vi.fn(),
    changeStock: vi.fn(async () => 0),
    returnLinesOfSale: vi.fn(async () => []),
    lockSale: vi.fn(async () => true),
    findAvailableBatchesForMedicine: vi.fn(async () => []),
    listIndents: vi.fn(),
    findIndentById: vi.fn(),
    findIndentBySaleId: vi.fn(async () => null),
    createIndent: vi.fn(),
    claimIndent: vi.fn(async () => true),
    setIndentLineDispensed: vi.fn(),
    listPurchases: vi.fn(),
    findPurchaseById: vi.fn(),
    createPurchase: vi.fn(),
    createAdjustment: vi.fn(),
    findCompletedSalesForPrescriptions: vi.fn(async () => []),
    findLastSaleOfPrescription: vi.fn(async () => null),
    countCompletedSalesOfPrescription: vi.fn(async () => 1),
    listSales: vi.fn(),
    findSaleById: vi.fn(),
    createSale: vi.fn(),
    createReturn: vi.fn(),
    createMovement: vi.fn(),
    batchBalance: vi.fn(async () => 0),
    createRegisterEntry: vi.fn(),
    overviewStats: vi.fn(),
  },
}));

const { pharmacyService, allocateFirstExpiry, allergyMatches, returnedPerLine, wardBillCategory } = await import('./pharmacy.service.ts');
const { pharmacyRepository: repo } = await import('./pharmacy.repository.ts');
const { pricingRepository: pricing } = await import('./pharmacy.pricing.repository.ts');
const { counterRepository: counterRepo } = await import('./pharmacy.counter.repository.ts');
const { parseCsv } = await import('./pharmacy.pricing.service.ts');
const { createMedicineBody, updateMedicineBody } = await import('./pharmacy.schemas.ts');
const { auditService } = await import('../../audit/index.ts');
const { billingService } = await import('../billing/index.ts');
const { opdService } = await import('../opd/index.ts');

const pharmacist = makeCtx(['pharmacy.read', 'pharmacy.medicines.manage', 'pharmacy.purchases.create', 'pharmacy.stock.adjust', 'pharmacy.dispense', 'pharmacy.returns.create']);

describe('allocateFirstExpiry', () => {
  it('allocates from batches in expiry order', () => {
    const batches = [
      { id: 'b1', quantity: 5 },
      { id: 'b2', quantity: 10 },
    ];
    const takes = allocateFirstExpiry(batches, 8);
    expect(takes).toEqual([
      { batchId: 'b1', quantity: 5 },
      { batchId: 'b2', quantity: 3 },
    ]);
  });

  it('returns null if total batch stock cannot cover requested quantity', () => {
    const batches = [{ id: 'b1', quantity: 4 }];
    const takes = allocateFirstExpiry(batches, 5);
    expect(takes).toBeNull();
  });
});

describe('pharmacyService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('listPrescriptions', () => {
    it("names the visit's doctor from staff records", async () => {
      vi.mocked(opdService.listCompletedPrescriptions).mockResolvedValue({
        rows: [{ id: 'visit-1', visitNumber: 'OPD-1', patientId: 'patient-1', doctorId: 'doc-1', completedAt: new Date('2026-11-22T10:00:00Z'), medicines: [{}] }],
        total: 1,
      } as never);
      const page = await pharmacyService.listPrescriptions(pharmacist, { page: 1, pageSize: 25 });
      expect(page.data[0]).toMatchObject({ doctorId: 'doc-1', doctorName: 'Dr Doctor', status: 'PENDING' });
    });

    it('finds a prescribed medicine by its name from the medicine list, not only by code', async () => {
      vi.mocked(opdService.findCompletedVisit).mockResolvedValue({
        id: 'visit-1', visitNumber: 'OPD-1', patientId: 'patient-1', doctorId: 'doc-1', completedAt: new Date('2026-11-22T10:00:00Z'),
        medicines: [{ id: 'line-1', medicineId: null, medicine: 'paracetamol 500 mg', dose: '1 tab', frequency: '1-1-1', duration: '3 days', instructions: null }],
      } as never);
      vi.mocked(repo.findMedicineByCodeOrName).mockResolvedValue({ id: 'med-1' } as never);
      vi.mocked(repo.findMedicineById).mockResolvedValue({ id: 'med-1', name: 'Paracetamol 500 mg', code: 'PCM500', batches: [] } as never);
      const rx = await pharmacyService.getPrescription(pharmacist, 'visit-1');
      expect(repo.findMedicineByCodeOrName).toHaveBeenCalledWith(pharmacist.user.branchId, 'paracetamol 500 mg');
      expect(rx.items[0]).toMatchObject({ medicine: 'paracetamol 500 mg', medicineId: 'med-1' });
    });
  });

  describe('medicine HSN code', () => {
    const base = { code: 'M1', name: 'Med', form: 'Tablet', priceMinor: 100 };
    it('accepts 4 to 8 digits and turns blank into null', () => {
      expect(createMedicineBody.parse({ ...base, hsnCode: '3004' }).hsnCode).toBe('3004');
      expect(createMedicineBody.parse({ ...base, hsnCode: '30049099' }).hsnCode).toBe('30049099');
      expect(createMedicineBody.parse({ ...base, hsnCode: ' ' }).hsnCode).toBeNull();
      expect(createMedicineBody.parse(base).hsnCode).toBeNull();
    });
    it('refuses too short, too long or non-digit codes', () => {
      for (const hsnCode of ['300', '300490991', '30A4']) expect(createMedicineBody.safeParse({ ...base, hsnCode }).success).toBe(false);
    });
    it('leaves HSN unchanged on update when omitted, and clears it with null', () => {
      expect(updateMedicineBody.parse({ version: 1 }).hsnCode).toBeUndefined();
      expect(updateMedicineBody.parse({ version: 1, hsnCode: null }).hsnCode).toBeNull();
      expect(updateMedicineBody.safeParse({ version: 1, hsnCode: '12' }).success).toBe(false);
    });
  });

  describe('createMedicine', () => {
    it('creates a new medicine and records audit', async () => {
      vi.mocked(repo.findMedicineByCode).mockResolvedValue(null);
      vi.mocked(repo.createMedicine).mockResolvedValue({
        id: 'med-1',
        hospitalId: pharmacist.user.hospitalId,
        branchId: pharmacist.user.branchId,
        code: 'PARACET500',
        name: 'Paracetamol 500mg',
        genericName: 'Paracetamol',
        category: 'Analgesics',
        form: 'Tablet',
        strength: '500 mg',
        unit: 'strip',
        priceMinor: 2000,
        taxPercent: 5,
        hsnCode: null,
        reorderLevel: 50,
        maxLevel: null,
        leadTimeDays: null,
        vedClass: null,
        schedule: null,
        quantityOnHand: 0,
        isActive: true,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 1,
        createdBy: pharmacist.user.id,
        updatedBy: pharmacist.user.id,
      } as never);

      const result = await pharmacyService.createMedicine(pharmacist, {
        code: 'PARACET500',
        name: 'Paracetamol 500mg',
        genericName: 'Paracetamol',
        category: 'Analgesics',
        form: 'Tablet',
        strength: '500 mg',
        unit: 'strip',
        priceMinor: 2000,
        taxPercent: 5,
        hsnCode: null,
        reorderLevel: 50,
        maxLevel: null,
        leadTimeDays: null,
        schedule: null,
        manufacturer: null, brandName: null, composition: null, unitsPerPack: null, packLabel: null, barcode: null, rackLocation: null, storageCondition: null, drugClass: null, inFormulary: true, vedClass: null,
      });

      expect(result.id).toBe('med-1');
      expect(result.code).toBe('PARACET500');
      expect(auditService.record).toHaveBeenCalled();
    });

    it('refuses duplicate medicine code in the branch', async () => {
      vi.mocked(repo.findMedicineByCode).mockResolvedValue({ id: 'med-existing' } as never);

      await expect(
        pharmacyService.createMedicine(pharmacist, {
          code: 'PARACET500',
          name: 'Paracetamol 500mg',
          genericName: null,
          category: null,
          form: 'Tablet',
          strength: null,
          unit: 'strip',
          priceMinor: 2000,
          taxPercent: 5,
          hsnCode: null,
          reorderLevel: 50,
          maxLevel: null,
          leadTimeDays: null,
          schedule: null,
        manufacturer: null, brandName: null, composition: null, unitsPerPack: null, packLabel: null, barcode: null, rackLocation: null, storageCondition: null, drugClass: null, inFormulary: true, vedClass: null,
        }),
      ).rejects.toThrow(/already exists/);
    });
  });

  describe('createPurchase', () => {
    it('refuses an invalid supplier', async () => {
      await expect(
        pharmacyService.createPurchase(pharmacist, {
          supplierId: 'supp-invalid',
          supplierInvoiceNumber: null,
          invoiceDate: null,
          note: null,
          purchaseOrderId: null,
          storeId: null,
          freightMinor: 0,
          invoiceTotalMinor: null,
          acceptMismatch: false,
          lines: [{ medicineId: 'med-1', batchNumber: 'B1', expiryDate: '2027-12-31', quantity: 10, freeQuantity: 0, unitCostMinor: 1000, mrpMinor: 1500, discountMinor: 0, taxPercent: 0 }],
        }),
      ).rejects.toThrow(/Choose an active supplier/);
    });

    it('refuses to receive a batch that has already expired', async () => {
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([{ id: 'med-1', name: 'Paracetamol' }] as never);
      await expect(
        pharmacyService.createPurchase(pharmacist, {
          supplierId: 'supp-1',
          supplierInvoiceNumber: null,
          invoiceDate: null,
          note: null,
          purchaseOrderId: null,
          storeId: null,
          freightMinor: 0,
          invoiceTotalMinor: null,
          acceptMismatch: false,
          lines: [{ medicineId: 'med-1', batchNumber: 'OLD', expiryDate: '2020-01-01', quantity: 10, freeQuantity: 0, unitCostMinor: 1000, mrpMinor: 1500, discountMinor: 0, taxPercent: 0 }],
        }),
      ).rejects.toMatchObject({ code: 'EXPIRED_ON_RECEIPT' });
    });

    it('reads the new purchase back inside its own transaction, before it is committed', async () => {
      const line = { medicineId: 'med-1', batchNumber: 'B1', expiryDate: new Date('2027-12-31'), quantity: 10, unitCostMinor: 1000, mrpMinor: 1500, lineTotalMinor: 10000 };
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([{ id: 'med-1' }] as never);
      vi.mocked(repo.createPurchase).mockResolvedValue({ id: 'pur-1', lines: [line] } as never);
      vi.mocked(repo.createBatch).mockResolvedValue({ id: 'batch-1' } as never);
      vi.mocked(repo.findPurchaseById).mockImplementation(async (_b, _id, db) =>
        ((db as unknown) === tx ? { id: 'pur-1', purchaseNumber: 'P-1', supplierId: 'supp-1', receivedAt: new Date(), invoiceDate: null, lines: [{ ...line, id: 'l1', medicine: { name: 'Paracetamol' } }] } : null) as never,
      );
      const purchase = await pharmacyService.createPurchase(pharmacist, {
        supplierId: 'supp-1',
        supplierInvoiceNumber: null,
        invoiceDate: null,
        note: null,
        purchaseOrderId: null,
        storeId: null,
        freightMinor: 0,
        invoiceTotalMinor: null,
        acceptMismatch: false,
        lines: [{ medicineId: 'med-1', batchNumber: 'B1', expiryDate: '2027-12-31', quantity: 10, freeQuantity: 0, unitCostMinor: 1000, mrpMinor: 1500, discountMinor: 0, taxPercent: 0 }],
      });
      expect(purchase).toMatchObject({ id: 'pur-1', supplierName: 'Med Corp', lineCount: 1 });
      expect(purchase.lines[0]).toMatchObject({ batchNumber: 'B1', batchId: 'batch-1' });
    });
  });

  describe('dispense and sales', () => {
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
    const medicine = { id: 'med-1', code: 'MED-1', name: 'Amoxicillin 500', genericName: 'Amoxicillin', isActive: true, priceMinor: 2000, taxPercent: 5, quantityOnHand: 50, reorderLevel: 10 };
    const batch = { id: 'batch-1', medicineId: 'med-1', batchNumber: 'B-1', expiryDate: inDays(100), quantity: 20 };
    const visit = { id: 'visit-1', patientId: 'patient-1', visitNumber: 'OPD-1', status: 'COMPLETED', medicines: [{ id: 'rx-1', medicineId: 'med-1', medicine: 'Amoxicillin 500' }] };
    const dispenseBody = (items: object[], extra: object = {}) => ({ visitId: 'visit-1', patientId: 'patient-1', note: null, allergyOverrideReason: null, items, ...extra }) as never;
    const line = { prescriptionItemId: 'rx-1', substitutionReason: null, medicineId: 'med-1', batchId: 'batch-1', quantity: 5 };

    beforeEach(async () => {
      const { patientsService } = await import('../patients/index.ts');
      const { opdService } = await import('../opd/index.ts');
      vi.mocked(patientsService.allergies).mockResolvedValue([]);
      vi.mocked(opdService.findCompletedVisit).mockResolvedValue(visit as never);
      vi.mocked(repo.findMedicineById).mockResolvedValue(medicine as never);
      vi.mocked(repo.findBatchById).mockResolvedValue(batch as never);
      vi.mocked(repo.changeStock).mockResolvedValue(45);
      vi.mocked(repo.createSale).mockResolvedValue({ id: 'sale-1', saleNumber: 'PHARMACY_SALE-0001' } as never);
      vi.mocked(repo.findSaleById).mockResolvedValue({ id: 'sale-1', saleNumber: 'PHARMACY_SALE-0001', patientId: 'patient-1', createdAt: new Date(), lines: [] } as never);
    });

    it('refuses to dispense to a patient who has died', async () => {
      const { patientsService } = await import('../patients/index.ts');
      vi.mocked(patientsService.brief).mockResolvedValueOnce({ id: 'patient-1', mrn: 'MRN-1', fullName: 'Patient Name', deceasedAt: new Date() } as never);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line]))).rejects.toMatchObject({ code: 'PATIENT_DECEASED' });
      expect(repo.changeStock).not.toHaveBeenCalled();
      expect(billingService.createSaleBill).not.toHaveBeenCalled();
    });

    it('refuses an expired batch', async () => {
      vi.mocked(repo.findBatchById).mockResolvedValue({ ...batch, batchNumber: 'B-OLD', expiryDate: inDays(-10) } as never);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line]))).rejects.toMatchObject({ code: 'EXPIRED_BATCH' });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });

    it('refuses when the conditional stock update finds too little (another counter took it)', async () => {
      vi.mocked(repo.changeStock).mockResolvedValue(null);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line]))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
      expect(billingService.createSaleBill).not.toHaveBeenCalled();
    });

    it('prices from the medicine master, takes stock by a conditional update and bills the sale', async () => {
      await pharmacyService.dispense(pharmacist, dispenseBody([{ ...line, unitPriceMinor: 1, taxPercent: 0 }]));
      expect(repo.changeStock).toHaveBeenCalledWith('med-1', 'batch-1', -5, expect.anything());
      const [, lines] = vi.mocked(repo.createSale).mock.calls[0]!;
      // 5 x ₹20 = ₹100, 5% tax = ₹5: the price sent by the browser is ignored.
      expect(lines[0]).toMatchObject({ unitPriceMinor: 2000, taxPercent: 5, taxMinor: 500, totalMinor: 10500, prescriptionItemId: 'rx-1' });
      expect(vi.mocked(repo.createSale).mock.calls[0]![0]).toMatchObject({ subtotalMinor: 10000, taxMinor: 500, totalMinor: 10500 });
      expect(billingService.createSaleBill).toHaveBeenCalled();
      expect(repo.createMovement).toHaveBeenCalledWith(expect.objectContaining({ type: 'DISPENSE', quantity: -5, balanceAfter: 45, referenceId: vi.mocked(repo.createSale).mock.calls[0]![0].id }), expect.anything());
    });

    it('puts a dispense to an admitted patient on the running stay bill, with no separate bill', async () => {
      const { ipdService } = await import('../ipd/index.ts');
      vi.mocked(ipdService.runningBillFor).mockResolvedValueOnce({ admissionId: 'adm-1', admissionNumber: 'IPD-1', billId: 'run-bill-1' });
      await pharmacyService.dispense(pharmacist, dispenseBody([line]));
      expect(billingService.createSaleBill).not.toHaveBeenCalled();
      expect(billingService.changeRunningBill).toHaveBeenCalledWith(
        pharmacist,
        'run-bill-1',
        expect.objectContaining({ add: [expect.objectContaining({ code: 'MED-1', quantity: 5, unitPriceMinor: 2000 })] }),
        expect.anything(),
      );
      expect(vi.mocked(repo.createSale).mock.calls[0]![0]).toMatchObject({ billId: 'run-bill-1' });
    });

    it('bills the sale on its own when the stay bill is already final', async () => {
      const { ipdService } = await import('../ipd/index.ts');
      vi.mocked(ipdService.runningBillFor).mockResolvedValueOnce({ admissionId: 'adm-1', admissionNumber: 'IPD-1', billId: 'run-bill-1' });
      vi.mocked(billingService.changeRunningBill).mockResolvedValueOnce(false);
      await pharmacyService.dispense(pharmacist, dispenseBody([line]));
      expect(billingService.createSaleBill).toHaveBeenCalledTimes(1);
    });

    it('can dispense part of a prescription', async () => {
      await pharmacyService.dispense(pharmacist, dispenseBody([{ ...line, quantity: 2 }]));
      expect(repo.changeStock).toHaveBeenCalledWith('med-1', 'batch-1', -2, expect.anything());
    });

    it('needs a reason to give a different medicine than prescribed, and records it', async () => {
      const other = { ...line, medicineId: 'med-2', batchId: 'batch-2' };
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([other]))).rejects.toMatchObject({ code: 'SUBSTITUTION_REASON_REQUIRED' });
      vi.mocked(repo.findMedicineById).mockResolvedValue({ ...medicine, id: 'med-2', name: 'Azithromycin', genericName: null } as never);
      vi.mocked(repo.findBatchById).mockResolvedValue({ ...batch, id: 'batch-2', medicineId: 'med-2' } as never);
      await pharmacyService.dispense(pharmacist, dispenseBody([{ ...other, substitutionReason: 'Out of stock, doctor agreed' }]));
      expect(vi.mocked(repo.createSale).mock.calls[0]![1][0]).toMatchObject({ substitutionReason: 'Out of stock, doctor agreed' });
    });

    it('stops at a recorded drug allergy until a reason is given, then audits the override', async () => {
      const { patientsService } = await import('../patients/index.ts');
      vi.mocked(patientsService.allergies).mockResolvedValue(['amoxicillin']);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line]))).rejects.toMatchObject({
        code: 'ALLERGY_WARNING',
        details: { allergyWarnings: [{ medicineId: 'med-1', allergens: ['amoxicillin'] }] },
      });
      expect(repo.changeStock).not.toHaveBeenCalled();

      await pharmacyService.dispense(pharmacist, dispenseBody([line], { allergyOverrideReason: 'Doctor confirmed: rash was not an allergy' }));
      expect(vi.mocked(auditService.record).mock.calls.at(-1)![1].summary).toMatch(/despite recorded allergy \(amoxicillin\): Doctor confirmed/);
    });

    it('checks allergies on a counter sale to a registered patient', async () => {
      const { patientsService } = await import('../patients/index.ts');
      vi.mocked(patientsService.allergies).mockResolvedValue(['Amoxicillin']);
      await expect(
        pharmacyService.createSale(pharmacist, { patientId: 'patient-1', priceListId: null, marginOverrideReason: null, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: 'batch-1', batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] }),
      ).rejects.toMatchObject({ code: 'ALLERGY_WARNING' });
    });

    it('copies the medicine HSN code onto the sale line and the bill line', async () => {
      vi.mocked(repo.findMedicineById).mockResolvedValue({ ...medicine, hsnCode: '3004' } as never);
      await pharmacyService.createSale(pharmacist, { patientId: 'patient-1', priceListId: null, marginOverrideReason: null, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: 'batch-1', batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] });
      expect(vi.mocked(repo.createSale).mock.calls[0]![1][0]).toMatchObject({ hsnCode: '3004', taxPercent: 5 });
      const bill = vi.mocked(billingService.createSaleBill).mock.calls[0]![1];
      expect(bill.items[0]).toMatchObject({ hsnSac: '3004' });
    });

    it('keeps a sale line without HSN as null', async () => {
      await pharmacyService.createSale(pharmacist, { patientId: null, priceListId: null, marginOverrideReason: null, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: 'batch-1', batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] });
      expect(vi.mocked(repo.createSale).mock.calls[0]![1][0]).toMatchObject({ hsnCode: null });
    });

    it('sells to a walk-in customer without a bill', async () => {
      await pharmacyService.createSale(pharmacist, { patientId: null, priceListId: null, marginOverrideReason: null, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: 'batch-1', batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] });
      expect(billingService.createSaleBill).not.toHaveBeenCalled();
      expect(vi.mocked(repo.createSale).mock.calls[0]![0]).toMatchObject({ billId: null, totalMinor: 2100 });
    });

    const walkIn = (extra: object = {}) => ({ ...{ patientId: null, priceListId: null, marginOverrideReason: null, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: 'batch-1', batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] }, ...extra }) as never;

    it('takes a walk-in sale on account: no payment row, the client and due date kept', async () => {
      await pharmacyService.createSale(pharmacist, walkIn({ credit: { clientName: 'Acme Ltd', dueDate: '2027-02-01', reference: 'PO-9' } }));
      expect(vi.mocked(repo.createSale).mock.calls[0]![0]).toMatchObject({ creditClientName: 'Acme Ltd', creditReference: 'PO-9', billId: null });
      expect(vi.mocked(repo.createSale).mock.calls[0]![0].creditDueDate).toEqual(new Date('2027-02-01T00:00:00.000Z'));
      const { counterRepository } = await import('./pharmacy.counter.repository.ts');
      expect(counterRepository.createPayments).not.toHaveBeenCalled();
    });

    it('refuses a sale on account with a payment or a patient', async () => {
      const credit = { clientName: 'Acme Ltd', dueDate: null, reference: null };
      await expect(pharmacyService.createSale(pharmacist, walkIn({ credit, payments: [{ mode: 'CASH', amountMinor: 2100, reference: null }] }))).rejects.toMatchObject({ code: 'CREDIT_SALE_NOT_PAID_NOW' });
      await expect(pharmacyService.createSale(pharmacist, walkIn({ credit, patientId: 'patient-1' }))).rejects.toMatchObject({ code: 'CREDIT_SALE_NOT_PAID_NOW' });
    });

    it('takes stock only from the chosen counter store', async () => {
      vi.mocked(repo.findAvailableBatchesForMedicine).mockResolvedValueOnce([{ ...batch, storeId: null, mrpMinor: 0, unitCostMinor: 0, markdownPercent: 0 }] as never);
      await pharmacyService.createSale(pharmacist, walkIn({ storeId: 'main', items: [{ medicineId: 'med-1', batchId: null, batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] }));
      expect(repo.findAvailableBatchesForMedicine).toHaveBeenCalledWith(expect.anything(), 'med-1', expect.anything(), expect.anything(), null);
    });

    it('does not filter by store when none is chosen', async () => {
      await pharmacyService.createSale(pharmacist, walkIn());
      expect(repo.findAvailableBatchesForMedicine).toHaveBeenCalledWith(expect.anything(), 'med-1', expect.anything(), expect.anything(), undefined);
    });

    it('refuses a batch that is in another store', async () => {
      vi.mocked(repo.findBatchById).mockResolvedValue({ ...batch, storeId: 'store-2' } as never);
      await expect(pharmacyService.createSale(pharmacist, walkIn({ storeId: 'main' }))).rejects.toMatchObject({ code: 'BATCH_NOT_IN_STORE' });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });

    it('repeats an earlier dispense of the same prescription as a refill, with the same checks', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValueOnce({ id: 'sale-0', status: 'COMPLETED', prescriptionId: 'visit-1', patientId: 'patient-1', lines: [] } as never);
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([{ ...medicine, schedule: null }] as never);
      await pharmacyService.dispense(pharmacist, dispenseBody([line], { refillOfSaleId: 'sale-0' }));
      expect(repo.changeStock).toHaveBeenCalledWith('med-1', 'batch-1', -5, expect.anything());
      expect(vi.mocked(auditService.record).mock.calls.at(-1)![1].summary).toMatch(/^Refilled prescription/);
    });

    it('refuses a refill once the prescription has had its refills (default 2)', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValueOnce({ id: 'sale-0', status: 'COMPLETED', prescriptionId: 'visit-1', patientId: 'patient-1', lines: [] } as never);
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([{ ...medicine, schedule: null }] as never);
      vi.mocked(repo.countCompletedSalesOfPrescription).mockResolvedValueOnce(3);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line], { refillOfSaleId: 'sale-0' }))).rejects.toMatchObject({ code: 'REFILL_LIMIT_REACHED', details: { refillsUsed: 2, refillsAllowed: 2 } });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });

    it('allows no refills when the setting is 0', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValueOnce({ id: 'sale-0', status: 'COMPLETED', prescriptionId: 'visit-1', patientId: 'patient-1', lines: [] } as never);
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([{ ...medicine, schedule: null }] as never);
      vi.mocked(repo.countCompletedSalesOfPrescription).mockResolvedValueOnce(1);
      vi.mocked(counterRepo.findSettings).mockResolvedValueOnce({ maxRefills: 0 } as never);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line], { refillOfSaleId: 'sale-0' }))).rejects.toMatchObject({ code: 'REFILL_LIMIT_REACHED' });
    });

    it('takes the batch markdown off a dispensed line and stops one below the margin floor without a reason', async () => {
      vi.mocked(repo.findBatchById).mockResolvedValue({ ...batch, mrpMinor: 0, unitCostMinor: 1900, markdownPercent: 20 } as never);
      vi.mocked(counterRepo.findSettings).mockResolvedValue({ marginFloorPercent: 40 } as never);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line], { marginOverrideReason: null }))).rejects.toMatchObject({ code: 'MARGIN_BELOW_FLOOR' });
      await pharmacyService.dispense(pharmacist, dispenseBody([line], { marginOverrideReason: 'Clearing stock' }));
      expect(vi.mocked(repo.createSale).mock.calls.at(-1)![1][0]).toMatchObject({ unitPriceMinor: 1600, markdownPercent: 20 });
      vi.mocked(counterRepo.findSettings).mockResolvedValue(null as never);
    });

    it('refuses a refill of another prescription or patient', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValueOnce({ id: 'sale-0', status: 'COMPLETED', prescriptionId: 'visit-2', patientId: 'patient-1', lines: [] } as never);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line], { refillOfSaleId: 'sale-0' }))).rejects.toMatchObject({ code: 'INVALID_REFILL' });
    });

    it('never refills a Schedule X or NDPS medicine', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValueOnce({ id: 'sale-0', status: 'COMPLETED', prescriptionId: 'visit-1', patientId: 'patient-1', lines: [] } as never);
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([{ ...medicine, schedule: 'NDPS' }] as never);
      await expect(pharmacyService.dispense(pharmacist, dispenseBody([line], { refillOfSaleId: 'sale-0' }))).rejects.toMatchObject({ code: 'REFILL_NOT_ALLOWED' });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });

    describe('receiving money on a sale on account', () => {
      const credited = { id: 'sale-1', saleNumber: 'S-1', status: 'COMPLETED', creditClientName: 'Acme Ltd', creditDueDate: null, creditReference: null, totalMinor: 10_000, roundOffMinor: 0, version: 1, createdAt: new Date(), createdBy: 'user-1', lines: [] };
      const pay = (amountMinor: number) => ({ version: 1, payments: [{ mode: 'UPI' as const, amountMinor, reference: null }] });

      it('records a part payment and audits it', async () => {
        vi.mocked(repo.findSaleById).mockResolvedValue(credited as never);
        await pharmacyService.settleCredit(pharmacist, 'sale-1', pay(4_000));
        const { counterRepository } = await import('./pharmacy.counter.repository.ts');
        expect(counterRepository.createPayments).toHaveBeenCalledWith([expect.objectContaining({ saleId: 'sale-1', amountMinor: 4_000 })], expect.anything());
        expect(vi.mocked(auditService.record).mock.calls.at(-1)![1].summary).toMatch(/Received ₹40.00 from Acme Ltd/);
      });

      it('tells accounts about each payment received, once per payment row', async () => {
        const { publish } = await import('../../common/events.ts');
        vi.mocked(publish).mockClear();
        vi.mocked(repo.findSaleById).mockResolvedValue(credited as never);
        await pharmacyService.settleCredit(pharmacist, 'sale-1', pay(4_000));
        expect(publish).toHaveBeenCalledTimes(1);
        expect(vi.mocked(publish).mock.calls[0]![1]).toMatchObject({ name: 'PharmacyCreditReceived', saleNumber: 'S-1', amountMinor: 4_000 });
      });

      it('refuses more than is outstanding', async () => {
        vi.mocked(repo.findSaleById).mockResolvedValue(credited as never);
        await expect(pharmacyService.settleCredit(pharmacist, 'sale-1', pay(10_001))).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
      });

      it('refuses a sale that was paid at the counter, and a stale version', async () => {
        vi.mocked(repo.findSaleById).mockResolvedValue({ ...credited, creditClientName: null } as never);
        await expect(pharmacyService.settleCredit(pharmacist, 'sale-1', pay(100))).rejects.toMatchObject({ code: 'NOT_A_CREDIT_SALE' });
        vi.mocked(repo.findSaleById).mockResolvedValue({ ...credited, version: 2 } as never);
        await expect(pharmacyService.settleCredit(pharmacist, 'sale-1', pay(100))).rejects.toMatchObject({ status: 409 });
      });
    });
  });

  describe('step 3: pricing on a sale', () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000);
    const med = { id: 'med-1', code: 'MED-1', name: 'Amoxicillin', genericName: null, isActive: true, priceMinor: 1000, taxPercent: 5, quantityOnHand: 50, reorderLevel: 0 };
    const bat = { id: 'batch-1', medicineId: 'med-1', batchNumber: 'B-1', expiryDate: day(100), quantity: 40, mrpMinor: 1260, unitCostMinor: 700, markdownPercent: 0 };
    const sale = (qty: number, extra: object = {}) =>
      pharmacyService.createSale(pharmacist, { patientId: null, priceListId: null, marginOverrideReason: undefined, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: null, batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: qty }], ...extra } as never);
    beforeEach(() => {
      vi.mocked(repo.findMedicineById).mockResolvedValue(med as never);
      vi.mocked(repo.findAvailableBatchesForMedicine).mockResolvedValue([bat] as never);
      vi.mocked(repo.changeStock).mockResolvedValue(10);
      vi.mocked(repo.createSale).mockResolvedValue({ id: 'sale-1', saleNumber: 'S-1' } as never);
      vi.mocked(repo.findSaleById).mockResolvedValue({ id: 'sale-1', saleNumber: 'S-1', patientId: null, createdAt: new Date(), lines: [] } as never);
      vi.mocked(counterRepo.findSettings).mockResolvedValue(null as never);
      vi.mocked(pricing.activeSchemesFor).mockResolvedValue([]);
      vi.mocked(pricing.findPriceList).mockResolvedValue(null as never);
    });

    it('keeps the medicine price with the default settings', async () => {
      await sale(2);
      const [header, lines] = vi.mocked(repo.createSale).mock.calls[0]!;
      expect(lines[0]).toMatchObject({ unitPriceMinor: 1000, priceSource: 'MEDICINE_PRICE', markdownPercent: 0, isScheme: false, schemeLabel: null });
      expect(header).toMatchObject({ subtotalMinor: 2000, taxMinor: 100, priceListId: null, priceListName: null });
    });

    it('prices from the batch MRP with the GST backed out, so the customer pays the MRP', async () => {
      vi.mocked(counterRepo.findSettings).mockResolvedValue({ priceSource: 'BATCH_MRP', mrpIncludesGst: true, marginFloorPercent: 0 } as never);
      await sale(2);
      const [header, lines] = vi.mocked(repo.createSale).mock.calls[0]!;
      expect(lines[0]).toMatchObject({ unitPriceMinor: 1200, priceSource: 'BATCH_MRP_INCL_GST' });
      expect(header).toMatchObject({ totalMinor: 2520 });
    });

    it('applies a price list percentage and records the list on the sale', async () => {
      vi.mocked(pricing.findPriceList).mockResolvedValue({ id: 'pl-1', name: 'Staff', isActive: true, discountPercent: 10 } as never);
      vi.mocked(pricing.priceListItemsFor).mockResolvedValue([]);
      await sale(2, { priceListId: 'pl-1' });
      const [header, lines] = vi.mocked(repo.createSale).mock.calls[0]!;
      expect(lines[0]).toMatchObject({ unitPriceMinor: 900 });
      expect(header).toMatchObject({ priceListId: 'pl-1', priceListName: 'Staff' });
    });

    it("a price list's own price for the medicine beats its percentage", async () => {
      vi.mocked(pricing.findPriceList).mockResolvedValue({ id: 'pl-1', name: 'Corp', isActive: true, discountPercent: 10 } as never);
      vi.mocked(pricing.priceListItemsFor).mockResolvedValue([{ medicineId: 'med-1', priceMinor: 800, discountPercent: null }] as never);
      await sale(1, { priceListId: 'pl-1' });
      expect(vi.mocked(repo.createSale).mock.calls[0]![1][0]).toMatchObject({ unitPriceMinor: 800 });
    });

    it('refuses an inactive price list', async () => {
      vi.mocked(pricing.findPriceList).mockResolvedValue({ id: 'pl-1', name: 'Old', isActive: false, discountPercent: 10 } as never);
      await expect(sale(1, { priceListId: 'pl-1' })).rejects.toMatchObject({ code: 'INVALID_PRICE_LIST' });
    });

    it('takes the near-expiry markdown off the unit price', async () => {
      vi.mocked(repo.findAvailableBatchesForMedicine).mockResolvedValue([{ ...bat, markdownPercent: 20 }] as never);
      await sale(1);
      expect(vi.mocked(repo.createSale).mock.calls[0]![1][0]).toMatchObject({ unitPriceMinor: 800, markdownPercent: 20 });
    });

    it('gives free units under a running scheme as a zero-priced flagged line', async () => {
      vi.mocked(pricing.activeSchemesFor).mockResolvedValue([{ medicineId: 'med-1', buyQty: 10, freeQty: 1 }] as never);
      await sale(10);
      const [header, lines] = vi.mocked(repo.createSale).mock.calls[0]!;
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatchObject({ quantity: 10, unitPriceMinor: 1000, isScheme: false });
      expect(lines[1]).toMatchObject({ quantity: 1, unitPriceMinor: 0, totalMinor: 0, isScheme: true, schemeLabel: 'Buy 10 get 1 free' });
      expect(header).toMatchObject({ subtotalMinor: 10000 });
    });

    it('stops a sale below the margin floor unless a reason is given', async () => {
      vi.mocked(counterRepo.findSettings).mockResolvedValue({ priceSource: 'MEDICINE_PRICE', mrpIncludesGst: true, marginFloorPercent: 40 } as never);
      await expect(sale(1, { marginOverrideReason: null })).rejects.toMatchObject({ code: 'MARGIN_BELOW_FLOOR' });
      await expect(sale(1, { marginOverrideReason: 'Clearing stock' })).resolves.toBeDefined();
    });
  });

  describe('step 3: medicine master', () => {
    const existing = { id: 'med-1', code: 'M1', name: 'Med', priceMinor: 1000, taxPercent: 5, hsnCode: '3004', version: 3, batches: [] };
    beforeEach(() => {
      vi.mocked(repo.findMedicineById).mockResolvedValue(existing as never);
    });

    it('refuses a barcode another medicine already has', async () => {
      vi.mocked(repo.findMedicineByCode).mockResolvedValue(null);
      vi.mocked(pricing.findMedicineByBarcode).mockResolvedValueOnce({ id: 'med-2', name: 'Other', code: 'O1' } as never);
      await expect(pharmacyService.createMedicine(pharmacist, { code: 'M9', name: 'New', form: 'Tablet', priceMinor: 100, barcode: 'ABC1234' } as never)).rejects.toMatchObject({ status: 409 });
      expect(repo.createMedicine).not.toHaveBeenCalled();
    });

    it('lets a medicine keep its own barcode on update', async () => {
      vi.mocked(pricing.findMedicineByBarcode).mockResolvedValueOnce({ id: 'med-1', name: 'Med', code: 'M1' } as never);
      vi.mocked(repo.updateMedicine).mockResolvedValue({ ...existing, version: 4 } as never);
      await expect(pharmacyService.updateMedicine(pharmacist, 'med-1', { version: 3, barcode: 'ABC1234', changeReason: null } as never)).resolves.toBeDefined();
    });

    it('writes a price history row for each of price and GST that changed, with the reason', async () => {
      vi.mocked(repo.updateMedicine).mockResolvedValue({ ...existing, priceMinor: 1200, taxPercent: 12, version: 4 } as never);
      await pharmacyService.updateMedicine(pharmacist, 'med-1', { version: 3, priceMinor: 1200, taxPercent: 12, changeReason: 'New MRP' } as never);
      const rows = vi.mocked(pricing.createPriceChanges).mock.calls[0]![0];
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'priceMinor', oldValue: '1000', newValue: '1200', reason: 'New MRP', changedBy: pharmacist.user.id })]));
      expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'taxPercent', oldValue: '5', newValue: '12' })]));
    });

    it('writes no history when price, GST and HSN are unchanged', async () => {
      vi.mocked(repo.updateMedicine).mockResolvedValue({ ...existing, version: 4 } as never);
      await pharmacyService.updateMedicine(pharmacist, 'med-1', { version: 3, changeReason: null } as never);
      expect(vi.mocked(pricing.createPriceChanges).mock.calls[0]![0]).toEqual([]);
    });
  });

  describe('step 3: CSV import of medicines', () => {
    const header = 'code,name,form,price,taxPercent,barcode\r\n';
    beforeEach(() => {
      vi.mocked(pricing.findMedicinesByCodes).mockResolvedValue([]);
      vi.mocked(pricing.findMedicinesByBarcodes).mockResolvedValue([]);
    });

    it('reads quoted cells with commas and quotes', () => {
      expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    });

    it('adds the good rows and reports each bad row, in rupees to paise', async () => {
      const result = await pharmacyService.importMedicines(pharmacist, { csv: header + 'P1,Para,Tablet,25.50,12,BAR1234\r\n,NoCode,Tablet,5,0,\r\nP2,Dup,Tablet,5,0,BAR1234\r\n', dryRun: false });
      expect(result).toMatchObject({ total: 3, valid: 1, created: 1, failed: 2 });
      expect(result.rows.map((r) => r.status)).toEqual(['OK', 'ERROR', 'ERROR']);
      expect(result.rows[2]!.errors[0]).toMatch(/barcode/);
      const saved = vi.mocked(pricing.createMedicines).mock.calls[0]![0];
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ code: 'P1', priceMinor: 2550, taxPercent: 12, barcode: 'BAR1234', quantityOnHand: 0 });
    });

    it('refuses a code or barcode that already exists', async () => {
      vi.mocked(pricing.findMedicinesByCodes).mockResolvedValue([{ code: 'P1' }] as never);
      const result = await pharmacyService.importMedicines(pharmacist, { csv: header + 'P1,Para,Tablet,5,0,\r\n', dryRun: false });
      expect(result.rows[0]!.errors[0]).toMatch(/already exists/);
      expect(pricing.createMedicines).not.toHaveBeenCalled();
    });

    it('saves nothing on a dry run', async () => {
      const result = await pharmacyService.importMedicines(pharmacist, { csv: header + 'P1,Para,Tablet,5,0,\r\n', dryRun: true });
      expect(result).toMatchObject({ valid: 1, created: 0, dryRun: true });
      expect(pricing.createMedicines).not.toHaveBeenCalled();
    });

    it('needs the code and name columns', async () => {
      await expect(pharmacyService.importMedicines(pharmacist, { csv: 'foo,bar\r\n1,2\r\n', dryRun: false })).rejects.toMatchObject({ code: 'IMPORT_COLUMNS' });
    });
  });

  describe('allergyMatches', () => {
    it('matches an allergen in the name or generic name, ignoring case', () => {
      expect(allergyMatches(['Penicillin', 'sulfa', ' '], { name: 'Penicillin V 250', genericName: null })).toEqual(['Penicillin']);
      expect(allergyMatches(['amoxicillin'], { name: 'Mox 500', genericName: 'Amoxicillin' })).toEqual(['amoxicillin']);
      expect(allergyMatches(['aspirin'], { name: 'Paracetamol', genericName: 'Paracetamol' })).toEqual([]);
    });
  });

  describe('getSale', () => {
    it('shows how much of each line was already returned', async () => {
      const batch = { batchNumber: 'B-1', expiryDate: new Date('2027-01-31') };
      const saleLine = (id: string, quantity: number) => ({ id, medicineId: 'med-1', batchId: 'batch-1', quantity, unitPriceMinor: 2000, taxPercent: 5, taxMinor: 100, totalMinor: 2100, substitutionReason: null, medicine: { name: 'Paracetamol' }, batch });
      vi.mocked(repo.findSaleById).mockResolvedValue({ id: 'sale-1', saleNumber: 'PHS-1', patientId: null, billId: null, createdAt: new Date(), lines: [saleLine('l1', 2), saleLine('l2', 3)] } as never);
      vi.mocked(repo.returnLinesOfSale).mockResolvedValue([{ saleLineId: null, medicineId: 'med-1', batchId: 'batch-1', quantity: 3 }]);
      const sale = await pharmacyService.getSale(pharmacist, 'sale-1');
      expect(sale.lines.map((l) => l.returnedQuantity)).toEqual([2, 1]);
    });
  });

  describe('createReturn', () => {
    const sale = {
      id: 'sale-1',
      saleNumber: 'PHS-0001',
      patientId: 'patient-1',
      lines: [{ id: 'line-1', medicineId: 'med-1', batchId: 'batch-1', quantity: 4, unitPriceMinor: 2000, totalMinor: 8400, medicine: { name: 'Paracetamol', code: 'PCM' }, batch: { batchNumber: 'B-1', expiryDate: new Date(Date.now() + 86_400_000 * 90) } }],
    };
    const body = (quantity: number, saleLineId: string | null = null) => ({ saleId: 'sale-1', reason: 'Course changed', refundMode: null, items: [{ saleLineId, medicineId: 'med-1', batchId: 'batch-1', quantity }] });

    beforeEach(() => {
      vi.mocked(repo.findSaleById).mockResolvedValue(sale as never);
      vi.mocked(repo.returnLinesOfSale).mockResolvedValue([{ saleLineId: 'line-1', medicineId: 'med-1', batchId: 'batch-1', quantity: 1 }]);
      vi.mocked(repo.changeStock).mockResolvedValue(30);
      vi.mocked(repo.createReturn).mockResolvedValue({ id: 'ret-1', returnNumber: 'R-1', createdAt: new Date(), lines: [] } as never);
    });

    it('refuses to return more than was sold less what came back already', async () => {
      await expect(pharmacyService.createReturn(pharmacist, body(4))).rejects.toMatchObject({ code: 'RETURN_OVER_SOLD' });
    });

    it('refunds the share of the line total and puts unexpired stock back', async () => {
      await pharmacyService.createReturn(pharmacist, body(3));
      expect(vi.mocked(repo.createReturn).mock.calls[0]![1][0]).toMatchObject({ quantity: 3, refundMinor: 6300 });
      expect(repo.changeStock).toHaveBeenCalledWith('med-1', 'batch-1', 3, expect.anything());
    });

    it('takes the return off the stay bill when the sale was put on it', async () => {
      vi.mocked(billingService.isRunningBill).mockResolvedValueOnce(true);
      vi.mocked(repo.findSaleById).mockResolvedValue({ ...sale, billId: 'run-bill-1' } as never);
      const result = await pharmacyService.createReturn(pharmacist, body(3));
      expect(billingService.changeRunningBill).toHaveBeenCalledWith(pharmacist, 'run-bill-1', expect.objectContaining({ credit: [{ code: 'PCM', unitPriceMinor: 2000, quantity: 3 }] }), expect.anything());
      expect(result.refundTo).toBe('RUNNING_BILL');
    });

    it('refuses a return against a cancelled sale, whose stock is already back', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValue({ ...sale, status: 'CANCELLED' } as never);
      await expect(pharmacyService.createReturn(pharmacist, body(1))).rejects.toMatchObject({ code: 'SALE_CANCELLED' });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });

    it('records the refund but keeps expired stock off the shelf', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValue({ ...sale, lines: [{ ...sale.lines[0]!, batch: { batchNumber: 'B-1', expiryDate: new Date(Date.now() - 86_400_000) } }] } as never);
      await pharmacyService.createReturn(pharmacist, body(1));
      expect(vi.mocked(repo.createReturn).mock.calls[0]![1][0]).toMatchObject({ refundMinor: 2100 });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });
  });

  describe('returns: limits by sale line, one at a time per sale', () => {
    const line = (id: string, quantity: number) => ({
      id,
      medicineId: 'med-1',
      batchId: 'batch-1',
      quantity,
      unitPriceMinor: 1000,
      totalMinor: quantity * 1000,
      medicine: { name: 'Paracetamol', code: 'PCM' },
      batch: { batchNumber: 'B-1', expiryDate: new Date(Date.now() + 86_400_000 * 90) },
    });
    const sale = { id: 'sale-1', saleNumber: 'PHS-1', patientId: 'patient-1', billId: null, lines: [line('l1', 2), line('l2', 3)] };
    const item = (quantity: number, saleLineId: string | null = null) => ({ saleLineId, medicineId: 'med-1', batchId: 'batch-1', quantity });

    beforeEach(() => {
      vi.mocked(repo.findSaleById).mockResolvedValue(sale as never);
      vi.mocked(repo.returnLinesOfSale).mockResolvedValue([]);
      vi.mocked(repo.changeStock).mockResolvedValue(10);
      vi.mocked(repo.createReturn).mockResolvedValue({ id: 'ret-1', returnNumber: 'R-1', createdAt: new Date(), lines: [] } as never);
    });

    it('locks the sale before reading what was returned', async () => {
      const order: string[] = [];
      vi.mocked(repo.lockSale).mockImplementationOnce(async () => (order.push('lock'), true));
      vi.mocked(repo.returnLinesOfSale).mockImplementationOnce(async () => (order.push('read'), []));
      await pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'Not needed', refundMode: null, items: [item(1)] });
      expect(order).toEqual(['lock', 'read']);
      expect(repo.lockSale).toHaveBeenCalledWith(pharmacist.user.branchId, 'sale-1', tx);
    });

    it('is not found when the sale cannot be locked in this branch', async () => {
      vi.mocked(repo.lockSale).mockResolvedValueOnce(false);
      await expect(pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'x', refundMode: null, items: [item(1)] })).rejects.toMatchObject({ status: 404 });
      expect(repo.createReturn).not.toHaveBeenCalled();
    });

    it('counts the whole sold quantity when two lines have the same medicine and batch', async () => {
      await pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'Not needed', refundMode: null, items: [item(4)] });
      const lines = vi.mocked(repo.createReturn).mock.calls[0]![1];
      expect(lines).toEqual([expect.objectContaining({ saleLineId: 'l1', quantity: 2, refundMinor: 2000 }), expect.objectContaining({ saleLineId: 'l2', quantity: 2, refundMinor: 2000 })]);
      await expect(pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'x', refundMode: null, items: [item(6)] })).rejects.toMatchObject({ code: 'RETURN_OVER_SOLD' });
    });

    it('keys the limit by the sale line when one is named', async () => {
      vi.mocked(repo.returnLinesOfSale).mockResolvedValue([{ saleLineId: 'l2', medicineId: 'med-1', batchId: 'batch-1', quantity: 3 }]);
      await expect(pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'x', refundMode: null, items: [item(1, 'l2')] })).rejects.toMatchObject({ code: 'RETURN_OVER_SOLD' });
      await pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'x', refundMode: null, items: [item(2, 'l1')] });
      expect(vi.mocked(repo.createReturn).mock.calls[0]![1]).toEqual([expect.objectContaining({ saleLineId: 'l1', quantity: 2 })]);
    });

    it('a counter sale return is refunded by the cashier, not the running bill', async () => {
      const ret = await pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'x', refundMode: null, items: [item(1)] });
      expect(ret.refundTo).toBe('CASHIER');
      expect(billingService.changeRunningBill).not.toHaveBeenCalled();
    });

    it('a ward return on an indent comes off the draft running bill', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValue({ ...sale, billId: 'run-bill-1' } as never);
      vi.mocked(repo.findIndentBySaleId).mockResolvedValueOnce({ id: 'ind-1', indentNumber: 'PH-IND-1', admissionId: 'adm-1' });
      const ret = await pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'Stopped', refundMode: null, items: [item(3)] });
      expect(ret.refundTo).toBe('RUNNING_BILL');
      expect(billingService.changeRunningBill).toHaveBeenCalledWith(
        pharmacist,
        'run-bill-1',
        expect.objectContaining({ credit: [{ code: 'PCM', unitPriceMinor: 1000, quantity: 2 }, { code: 'PCM', unitPriceMinor: 1000, quantity: 1 }] }),
        tx,
      );
    });

    it('a ward return after the bill is final is refunded by the cashier', async () => {
      vi.mocked(repo.findSaleById).mockResolvedValue({ ...sale, billId: 'run-bill-1' } as never);
      vi.mocked(repo.findIndentBySaleId).mockResolvedValueOnce({ id: 'ind-1', indentNumber: 'PH-IND-1', admissionId: 'adm-1' });
      vi.mocked(billingService.changeRunningBill).mockResolvedValueOnce(false);
      expect((await pharmacyService.createReturn(pharmacist, { saleId: 'sale-1', reason: 'x', refundMode: null, items: [item(1)] })).refundTo).toBe('CASHIER');
    });
  });

  describe('returnedPerLine', () => {
    const lines = [
      { id: 'l1', medicineId: 'm', batchId: 'b', quantity: 2 },
      { id: 'l2', medicineId: 'm', batchId: 'b', quantity: 3 },
    ];
    it('fills older returns without a line over the matching lines in order', () => {
      expect([...returnedPerLine(lines, [{ saleLineId: null, medicineId: 'm', batchId: 'b', quantity: 4 }]).values()]).toEqual([2, 2]);
    });
    it('counts named lines first', () => {
      const out = returnedPerLine(lines, [
        { saleLineId: null, medicineId: 'm', batchId: 'b', quantity: 1 },
        { saleLineId: 'l1', medicineId: 'm', batchId: 'b', quantity: 2 },
      ]);
      expect([...out.values()]).toEqual([2, 1]);
    });
  });

  describe("expiry uses the hospital's date, not the server's", () => {
    afterEach(() => vi.useRealTimers());
    const medicine = { id: 'med-1', code: 'MED-1', name: 'Amoxicillin', genericName: null, isActive: true, priceMinor: 100, taxPercent: 0, quantityOnHand: 50, reorderLevel: 0 };
    const sell = () => pharmacyService.createSale(pharmacist, { patientId: null, priceListId: null, marginOverrideReason: null, storeId: undefined, credit: null, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, safetyOverrideReason: null, externalPrescriptionId: null, payer: null, billDiscountPercent: null, billDiscountMinor: null, discountReason: null, payments: [], tenderedMinor: null, items: [{ medicineId: 'med-1', batchId: 'batch-1', batchOverrideReason: null, counselling: null, discountPercent: null, discountMinor: null, quantity: 1 }] });

    beforeEach(() => {
      vi.mocked(repo.findMedicineById).mockResolvedValue(medicine as never);
      vi.mocked(repo.findBatchById).mockResolvedValue({ id: 'batch-1', medicineId: 'med-1', batchNumber: 'B-1', expiryDate: new Date('2026-11-12T00:00:00Z'), quantity: 5 } as never);
      vi.mocked(repo.changeStock).mockResolvedValue(4);
      vi.mocked(repo.createSale).mockResolvedValue({ id: 'sale-1' } as never);
      vi.mocked(repo.findSaleById).mockResolvedValue({ id: 'sale-1', saleNumber: 'S', patientId: null, createdAt: new Date(), lines: [] } as never);
    });

    it('refuses a batch that expired yesterday in India though it is still that day in UTC', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-12T20:00:00Z')); // 13 Nov 01:30 in Kolkata
      await expect(sell()).rejects.toMatchObject({ code: 'EXPIRED_BATCH' });
    });

    it('sells a batch that expires today where the hospital is', async () => {
      const { settingsService } = await import('../settings/index.ts');
      vi.mocked(settingsService.getHospitalSummary).mockResolvedValueOnce({ timezone: 'America/New_York' } as never);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-13T02:00:00Z')); // still 12 Nov in New York
      await expect(sell()).resolves.toBeDefined();
    });

    it("lists batches against the hospital's date", async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-12T20:00:00Z'));
      vi.mocked(repo.listBatches).mockResolvedValue({
        rows: [{ id: 'b', medicineId: 'm', medicine: { name: 'A', code: 'A' }, batchNumber: 'B', expiryDate: new Date('2026-11-12T00:00:00Z'), quantity: 1, unitCostMinor: 0, mrpMinor: 0, receivedAt: new Date() }],
        total: 1,
      } as never);
      const page = await pharmacyService.listBatches(pharmacist, { page: 1, pageSize: 25 } as never);
      expect(repo.listBatches).toHaveBeenCalledWith(pharmacist.user.branchId, expect.anything(), new Date('2026-11-13T00:00:00Z'));
      expect(page.data[0]).toMatchObject({ isExpired: true, isNearExpiry: false });
    });
  });

  describe('ward indents', () => {
    const med = { id: 'med-1', code: 'PCM', name: 'Paracetamol', genericName: 'Paracetamol', form: 'Tablet', strength: null, unit: 'tab', isActive: true, priceMinor: 200, taxPercent: 5, quantityOnHand: 30, reorderLevel: 0 };
    const indent = (over: object = {}) => ({
      id: 'ind-1',
      indentNumber: 'PH-IND-1',
      admissionId: 'adm-1',
      admissionNumber: 'IPD-1',
      patientId: 'patient-1',
      wardName: 'Ward A',
      bedCode: 'A-01',
      status: 'REQUESTED',
      note: null,
      saleId: null,
      dispensedAt: null,
      dispensedBy: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      version: 1,
      createdAt: new Date(),
      createdBy: 'nurse-1',
      lines: [{ id: 'il-1', medicineId: 'med-1', quantity: 10, dispensedQuantity: 0, note: null, medicine: med }],
      ...over,
    });
    const dispense = (quantity: number, extra: object = {}) => pharmacyService.dispenseIndent(pharmacist, 'ind-1', { version: 1, note: null, allergyOverrideReason: null, prescriberName: null, prescriberRegistrationNumber: null, items: [{ indentLineId: 'il-1', quantity }], ...extra });
    const nurse = makeCtx(['pharmacy.indents.read', 'pharmacy.indents.create']);

    beforeEach(async () => {
      const { ipdService } = await import('../ipd/index.ts');
      const { patientsService } = await import('../patients/index.ts');
      vi.mocked(ipdService.admissionBrief).mockResolvedValue({ id: 'adm-1', admissionNumber: 'IPD-1', patientId: 'patient-1', billId: 'run-bill-1', status: 'ADMITTED', wardName: 'Ward A', bedCode: 'A-01' } as never);
      vi.mocked(patientsService.allergies).mockResolvedValue([]);
      vi.mocked(repo.findIndentById).mockResolvedValue(indent() as never);
      vi.mocked(repo.findMedicineById).mockResolvedValue(med as never);
      vi.mocked(repo.findBatchById).mockImplementation(async (_b, id) => ({ id, medicineId: 'med-1', batchNumber: id, expiryDate: new Date(Date.now() + 86_400_000 * 60), quantity: 20 }) as never);
      vi.mocked(repo.findAvailableBatchesForMedicine).mockResolvedValue([
        { id: 'b-soon', quantity: 4 },
        { id: 'b-later', quantity: 20 },
      ] as never);
      vi.mocked(repo.changeStock).mockResolvedValue(20);
      vi.mocked(repo.claimIndent).mockResolvedValue(true);
      vi.mocked(billingService.changeRunningBill).mockResolvedValue(true);
    });

    it('raises an indent for an admitted patient with the ward and bed', async () => {
      vi.mocked(repo.findMedicinesByIds).mockResolvedValue([med] as never);
      vi.mocked(repo.createIndent).mockResolvedValue({ id: 'ind-1' } as never);
      await pharmacyService.createIndent(nurse, { admissionId: 'adm-1', note: null, lines: [{ medicineId: 'med-1', quantity: 10, note: null }] });
      expect(vi.mocked(repo.createIndent).mock.calls[0]![0]).toMatchObject({ indentNumber: 'PHARMACY_INDENT-0001', admissionId: 'adm-1', patientId: 'patient-1', wardName: 'Ward A', bedCode: 'A-01' });
      expect(vi.mocked(auditService.record).mock.calls.at(-1)![1]).toMatchObject({ patientId: 'patient-1' });
    });

    it('refuses an indent once the patient is discharged', async () => {
      const { ipdService } = await import('../ipd/index.ts');
      vi.mocked(ipdService.admissionBrief).mockResolvedValueOnce({ status: 'DISCHARGED' } as never);
      await expect(pharmacyService.createIndent(nurse, { admissionId: 'adm-1', note: null, lines: [{ medicineId: 'med-1', quantity: 1, note: null }] })).rejects.toMatchObject({ code: 'ADMISSION_NOT_ACTIVE' });
    });

    it('dispenses first expiry first and adds the cost to the running bill', async () => {
      await dispense(10);
      expect(repo.claimIndent).toHaveBeenCalledWith('ind-1', 1, expect.objectContaining({ status: 'DISPENSED' }), tx);
      expect(repo.changeStock).toHaveBeenNthCalledWith(1, 'med-1', 'b-soon', -4, tx);
      expect(repo.changeStock).toHaveBeenNthCalledWith(2, 'med-1', 'b-later', -6, tx);
      expect(billingService.changeRunningBill).toHaveBeenCalledWith(
        pharmacist,
        'run-bill-1',
        expect.objectContaining({ add: [expect.objectContaining({ code: 'PCM', quantity: 4, unitPriceMinor: 200, tax: { name: 'GST 5%', rateBasisPoints: 500 } }), expect.objectContaining({ quantity: 6 })] }),
        tx,
      );
      expect(vi.mocked(repo.createSale).mock.calls[0]![0]).toMatchObject({ billId: 'run-bill-1', patientId: 'patient-1', totalMinor: 2100 });
      expect(repo.setIndentLineDispensed).toHaveBeenCalledWith('il-1', 10, tx);
    });

    it('can dispense part of an indent, but never more than was asked for', async () => {
      await dispense(3);
      expect(repo.setIndentLineDispensed).toHaveBeenCalledWith('il-1', 3, tx);
      await expect(dispense(11)).rejects.toMatchObject({ code: 'OVER_INDENT' });
    });

    it('refuses when there is not enough stock in date', async () => {
      vi.mocked(repo.findAvailableBatchesForMedicine).mockResolvedValue([{ id: 'b-soon', quantity: 4 }] as never);
      await expect(dispense(5)).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
      expect(billingService.changeRunningBill).not.toHaveBeenCalled();
    });

    it('stops at a recorded allergy until a reason is given', async () => {
      const { patientsService } = await import('../patients/index.ts');
      vi.mocked(patientsService.allergies).mockResolvedValue(['paracetamol']);
      await expect(dispense(2)).rejects.toMatchObject({ code: 'ALLERGY_WARNING' });
      expect(repo.changeStock).not.toHaveBeenCalled();
      await dispense(2, { allergyOverrideReason: 'Doctor confirmed' });
      expect(repo.changeStock).toHaveBeenCalled();
    });

    it('cannot be dispensed twice: a lost claim is refused in words', async () => {
      vi.mocked(repo.claimIndent).mockResolvedValueOnce(false);
      vi.mocked(repo.findIndentById).mockResolvedValueOnce(indent() as never).mockResolvedValueOnce(indent({ status: 'DISPENSED', version: 2 }) as never);
      await expect(dispense(2)).rejects.toMatchObject({ code: 'INDENT_NOT_OPEN' });
      expect(repo.changeStock).not.toHaveBeenCalled();
    });

    it('refuses when the running bill is already final', async () => {
      vi.mocked(billingService.changeRunningBill).mockResolvedValueOnce(false);
      await expect(dispense(2)).rejects.toMatchObject({ code: 'BILL_NOT_DRAFT' });
      expect(repo.createSale).not.toHaveBeenCalled();
    });

    it('refuses after discharge', async () => {
      const { ipdService } = await import('../ipd/index.ts');
      vi.mocked(ipdService.admissionBrief).mockResolvedValueOnce({ status: 'DISCHARGED', billId: 'run-bill-1' } as never);
      await expect(dispense(2)).rejects.toMatchObject({ code: 'ADMISSION_NOT_ACTIVE' });
    });

    it('the ward withdraws an open indent with a reason', async () => {
      await pharmacyService.cancelIndent(nurse, 'ind-1', { version: 1, reason: 'Medicine stopped' });
      expect(repo.claimIndent).toHaveBeenCalledWith('ind-1', 1, expect.objectContaining({ status: 'CANCELLED', cancelReason: 'Medicine stopped' }), tx);
      vi.mocked(repo.findIndentById).mockResolvedValueOnce(indent({ status: 'DISPENSED' }) as never);
      await expect(pharmacyService.cancelIndent(nurse, 'ind-1', { version: 1, reason: 'x' })).rejects.toMatchObject({ code: 'INDENT_NOT_OPEN' });
    });

    it('audits a read of the indent with the patient', async () => {
      await pharmacyService.getIndent(pharmacist, 'ind-1');
      expect(vi.mocked(auditService.record).mock.calls.at(-1)![1]).toMatchObject({ action: 'read', patientId: 'patient-1' });
    });
  });
});

describe('wardBillCategory', () => {
  it('puts injections and IV fluids, consumables and medicines under their own bill heads', () => {
    expect(wardBillCategory({ form: 'Injection' })).toBe('INJECTION_IV');
    expect(wardBillCategory({ form: 'IV fluid' })).toBe('INJECTION_IV');
    expect(wardBillCategory({ form: 'Vial', category: 'Antibiotics' })).toBe('INJECTION_IV');
    expect(wardBillCategory({ form: 'Syringe' })).toBe('CONSUMABLE');
    expect(wardBillCategory({ form: 'Unit', category: 'Surgical consumables' })).toBe('CONSUMABLE');
    expect(wardBillCategory({ form: 'Tablet', category: 'Analgesics' })).toBe('PHARMACY');
    expect(wardBillCategory({ form: 'Syrup' })).toBe('PHARMACY');
  });
});

describe('getOverview', () => {
  const stats = { totalMedicines: 3, lowStockCount: 1, nearExpiryCount: 0, expiredCount: 0, totalStockValueMinor: 90000, todaySalesCount: 2, todaySalesMinor: 4000 };

  it('leaves out the money totals for a pharmacist', async () => {
    vi.mocked(repo.overviewStats).mockResolvedValue(stats);
    expect(await pharmacyService.getOverview(pharmacist)).toEqual({ ...stats, totalStockValueMinor: null, todaySalesMinor: null });
  });

  it('includes them with reports.revenue', async () => {
    vi.mocked(repo.overviewStats).mockResolvedValue(stats);
    expect(await pharmacyService.getOverview(makeCtx(['pharmacy.read', 'reports.revenue']))).toEqual(stats);
  });
});

describe('totals for the accounts day-end', () => {
  const range = { start: new Date('2026-12-04T18:30:00Z'), end: new Date('2026-12-05T18:30:00Z') };

  it('counts walk-in counter sales and their returns, as numbers', async () => {
    vi.mocked(repo.counterSalesTotals).mockResolvedValueOnce({ sales: { total: 11800n, tax: 1800n }, returns: { total: null, tax: null } });
    expect(await pharmacyService.counterSalesTotals(pharmacist, range)).toEqual({ salesMinor: 11800, salesTaxMinor: 1800, returnsMinor: 0, returnsTaxMinor: 0 });
    expect(repo.counterSalesTotals).toHaveBeenCalledWith(pharmacist.user.branchId, range);
  });

  it('counts medicines received and supplier credits', async () => {
    vi.mocked(repo.supplierTotals).mockResolvedValueOnce({ purchases: 50000n, credits: null });
    expect(await pharmacyService.supplierTotals(pharmacist, range)).toEqual({ purchasesMinor: 50000, creditsMinor: 0 });
  });
});
