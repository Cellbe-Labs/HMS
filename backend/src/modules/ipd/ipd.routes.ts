import { createRouter } from '../../common/router.ts';
import { ipdController as c } from './ipd.controller.ts';

const r = createRouter();

// The admitted list and its bed, doctor, status and bill clearance: the split-off list permission also opens it.
const listRead = { anyPermission: ['ipd.read', 'ipd.list.read'] } as const;
// Notes, medication charts and the discharge summary: clinical staff only. Reception and billing
// hold ipd.read (admitted list, bed, doctor, status, running bill) but not this.
const clinicalRead = { permission: 'ipd.clinical.read' } as const;
const admit = { permission: 'ipd.admit' } as const;
const notesWrite = { permission: 'ipd.notes.write' } as const;
const medOrder = { permission: 'ipd.medications.order' } as const;
const medGive = { permission: 'ipd.medications.give' } as const;
const transfer = { permission: 'ipd.transfer' } as const;
const dischargeSummary = { permission: 'ipd.discharge.summary' } as const;
const dischargeClear = { permission: 'ipd.discharge.clear' } as const;

// Cost estimate for a planned admission (read-only)
r.get('/ipd/estimate', listRead, c.estimate);

// Admissions
r.get('/ipd/admissions/summary', listRead, c.admissionsSummary);
r.get('/ipd/admissions/open-for-patient', { anyPermission: ['ipd.read', 'ipd.list.read', 'lab.orders.create', 'radiology.orders.create'] }, c.openForPatient);
r.get('/ipd/admissions', listRead, c.listAdmissions);
r.post('/ipd/admissions', admit, c.admit);
r.get('/ipd/admissions/:id', listRead, c.getAdmission);
r.post('/ipd/admissions/:id/transfer', transfer, c.transferBed);

// Clinical notes
r.get('/ipd/admissions/:id/notes', clinicalRead, c.listNotes);
r.post('/ipd/admissions/:id/notes', notesWrite, c.addNote);
r.post('/ipd/admissions/:id/notes/:noteId/error', notesWrite, c.markNoteError);

// Medication Administration Chart (MAR)
r.get('/ipd/admissions/:id/medications', clinicalRead, c.listMedications);
r.post('/ipd/admissions/:id/medications', medOrder, c.orderMedication);
r.post('/ipd/admissions/:id/medications/:orderId/stop', medOrder, c.stopMedicationOrder);
r.post('/ipd/admissions/:id/medications/:orderId/doses', medGive, c.recordMedicationDose);
r.post('/ipd/admissions/:id/medications/:orderId/doses/:doseId/error', medGive, c.markDoseError);

// Running Bill
r.get('/ipd/admissions/:id/bill', listRead, c.getRunningBill);
r.post('/ipd/admissions/:id/bill/charges', { permission: 'billing.bills.create' }, c.addCharge);
r.post('/ipd/admissions/:id/bill/finalise', dischargeClear, c.finaliseBill);

// Discharge
r.post('/ipd/admissions/:id/discharge-summary', dischargeSummary, c.saveDischargeSummary);
r.post('/ipd/admissions/:id/discharge', dischargeClear, c.discharge);

export const ipdRoutes = r.router;
