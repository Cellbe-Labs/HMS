import type { Db } from '../database/client.ts';
import type { AuthedContext } from './request-context.ts';

export interface OpdVisitCompletedEvent {
  name: 'OpdVisitCompleted';
  visitId: string;
  patientId: string;
  doctorId: string;
  branchId: string;
  hospitalId: string;
  // settings_service ids of the services ordered on the visit (lab tests and imaging).
  serviceIds: string[];
  // How many prescription lines the visit has; the pharmacy worklist shows it as waiting when above 0.
  medicineCount?: number;
}

export interface LabResultVerifiedEvent {
  name: 'LabResultVerified';
  orderId: string;
  patientId: string;
  orderingDoctorId: string | null;
  branchId: string;
  hospitalId: string;
}

export interface LabCriticalResultEvent {
  name: 'LabCriticalResult';
  orderId: string;
  patientId: string;
  orderingDoctorId: string | null;
  parameterName: string;
  value: string;
  flag: 'LL' | 'HH';
  branchId: string;
  hospitalId: string;
}

// A radiologist released an imaging report marked as a critical finding. Notifications alerts the
// ordering doctor (staff id) and the radiologists, inside the release transaction.
export interface RadiologyCriticalFindingEvent {
  name: 'RadiologyCriticalFinding';
  orderId: string;
  accessionNumber: string;
  studyName: string;
  patientId: string;
  orderingDoctorId: string | null;
  branchId: string;
  hospitalId: string;
}

export interface IpdPatientAdmittedEvent {
  name: 'IpdPatientAdmitted';
  admissionId: string;
  patientId: string;
  wardId: string;
  bedId: string;
  // The doctor the patient is admitted under; notifications alerts them (else everyone with ipd.read).
  admittingDoctorId?: string | null;
  admissionNumber: string;
  // Set for an admission from Emergency: that case is closed as admitted.
  emergencyCaseId?: string | null;
  branchId: string;
  hospitalId: string;
}

// A walk-in sale on account (credit) was made: accounts books it against a receivable instead of cash.
// totalMinor is what the client owes (with round-off); taxMinor the GST inside it.
export interface PharmacyCreditSaleMadeEvent {
  name: 'PharmacyCreditSaleMade';
  saleId: string;
  saleNumber: string;
  totalMinor: number;
  taxMinor: number;
  // The hospital's date of the sale, YYYY-MM-DD.
  day: string;
  branchId: string;
  hospitalId: string;
}

// Money received on a sale on account. paymentId is the stable reference (one per payment row).
export interface PharmacyCreditReceivedEvent {
  name: 'PharmacyCreditReceived';
  paymentId: string;
  saleNumber: string;
  amountMinor: number;
  // CASH, else it is treated as a bank receipt (UPI, CARD, CHEQUE).
  mode: string;
  receivedOn: string;
  branchId: string;
  hospitalId: string;
}

export interface PharmacyStockLowEvent {
  name: 'PharmacyStockLow';
  medicineId: string;
  medicineName: string;
  currentStock: number;
  reorderLevel: number;
  branchId: string;
  hospitalId: string;
}

// A batch is inside its near-expiry window; sent once per batch per day.
export interface PharmacyNearExpiryEvent {
  name: 'PharmacyNearExpiry';
  batchId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  // How many batches this scan reported in all, so one notification can say so.
  runBatchCount?: number;
  branchId: string;
  hospitalId: string;
}

// Pharmacy paid a supplier (published inside the transaction that records the payment). Accounts
// posts it: payables debited, cash or bank credited. paymentId is the stable reference.
export interface PharmacySupplierPaymentMadeEvent {
  name: 'PharmacySupplierPaymentMade';
  paymentId: string;
  paymentNumber: string;
  supplierId: string;
  amountMinor: number;
  // CASH, else it is treated as a bank payment (UPI, CARD, BANK_TRANSFER, CHEQUE ...).
  mode: string;
  // The hospital's date of the payment, YYYY-MM-DD.
  paidOn: string;
  branchId: string;
  hospitalId: string;
}

export interface InventoryStockLowEvent {
  name: 'InventoryStockLow';
  itemId: string;
  itemName: string;
  currentStock: number;
  reorderLevel: number;
  branchId: string;
  hospitalId: string;
}

export interface BillingBillCancelledEvent {
  name: 'BillingBillCancelled';
  billId: string;
  source: 'MANUAL' | 'OPD' | 'IPD' | 'PHARMACY';
  patientId: string;
  branchId: string;
  hospitalId: string;
}

// A duplicate patient record was merged into another. Every module that stores patient_id moves
// its rows from mergedPatientId to keptPatientId, inside the merge transaction.
export interface PatientsMergedEvent {
  name: 'PatientsMerged';
  keptPatientId: string;
  mergedPatientId: string;
  branchId: string;
  hospitalId: string;
}

// A blood bag was issued to a patient on a blood request (inside the issue transaction, after the
// bag was claimed, so once per bag). Blood bank has already charged an admitted patient's running
// bill itself (billId on the unit), so no handler may charge it again. Notifications tells the
// person who asked for the blood that the bag is on its way.
export interface BloodbankUnitIssuedEvent {
  name: 'BloodbankUnitIssued';
  requestId: string;
  requestNumber: string;
  unitId: string;
  bagNumber: string;
  // The user who raised the blood request (auth user id), told of the issue.
  requestedBy: string | null;
  component: 'WHOLE_BLOOD' | 'PRBC' | 'FFP' | 'PLATELETS' | 'CRYO';
  bloodGroup: 'A_POS' | 'A_NEG' | 'B_POS' | 'B_NEG' | 'AB_POS' | 'AB_NEG' | 'O_POS' | 'O_NEG';
  patientId: string;
  branchId: string;
  hospitalId: string;
}

// IPD released a bed (discharge, or the old bed on a transfer); the bed is now CLEANING.
// Housekeeping raises a discharge (terminal) clean request, inside the releasing transaction.
export interface BedsBedReleasedEvent {
  name: 'BedsBedReleased';
  bedId: string;
  admissionId: string;
  patientId: string | null;
  branchId: string;
  hospitalId: string;
}

// An ambulance trip for a registered patient was completed with a charge. Billing adds the charge
// (paise) to the patient's bill, inside the completion transaction. serviceId is the settings
// service (ambulance tariff) it was priced from, or null when the charge was typed in.
export interface AmbulanceTripCompletedEvent {
  name: 'AmbulanceTripCompleted';
  tripId: string;
  tripNumber: string;
  tripType: 'EMERGENCY_PICKUP' | 'INTER_FACILITY' | 'DISCHARGE_DROP';
  patientId: string;
  serviceId: string | null;
  chargeMinor: number;
  branchId: string;
  hospitalId: string;
}

// An insurance claim was settled (fully or in part) by the payer. Billing can record the payer's
// payment (settledMinor, with TDS) against the bill (inside the settlement transaction).
export interface InsuranceClaimSettledEvent {
  name: 'InsuranceClaimSettled';
  claimId: string;
  claimNumber: string;
  billId: string;
  patientId: string;
  // The TPA if the policy has one, else the insurer.
  payerName: string;
  claimedMinor: number;
  settledMinor: number;
  tdsMinor: number;
  disallowedMinor: number;
  // YYYY-MM-DD
  settledOn: string;
  settlementReference: string | null;
  branchId: string;
  hospitalId: string;
}

// A patient's death was recorded for the first time (emergency, mortuary). Runs inside the
// recording transaction: IPD closes an open admission and frees the bed, the portal switches off
// links shared with the patient.
export interface PatientsDeceasedEvent {
  name: 'PatientsDeceased';
  patientId: string;
  diedAt: Date;
  branchId: string;
  hospitalId: string;
}

export type DomainEvent =
  | PatientsMergedEvent
  | PatientsDeceasedEvent
  | OpdVisitCompletedEvent
  | LabResultVerifiedEvent
  | LabCriticalResultEvent
  | RadiologyCriticalFindingEvent
  | IpdPatientAdmittedEvent
  | PharmacyStockLowEvent
  | PharmacySupplierPaymentMadeEvent
  | PharmacyCreditSaleMadeEvent
  | PharmacyCreditReceivedEvent
  | PharmacyNearExpiryEvent
  | InventoryStockLowEvent
  | BillingBillCancelledEvent
  | BloodbankUnitIssuedEvent
  | CssdLoadRecalledEvent
  | BedsBedReleasedEvent
  | AmbulanceTripCompletedEvent
  | InsuranceClaimSettledEvent;

// A sterilisation load failed an indicator; every set of it went to "Needs reprocessing"
// (inside the recording transaction). issuedSets were out at a department at the time and may
// reach a patient: notifications can alert those departments.
export interface CssdLoadRecalledEvent {
  name: 'CssdLoadRecalled';
  cycleId: string;
  cycleNumber: string;
  setIds: string[];
  issuedSets: { setId: string; code: string; departmentId: string }[];
  branchId: string;
  hospitalId: string;
}

export type DomainEventName = DomainEvent['name'];

export type EventHandler<E extends DomainEvent> = (ctx: AuthedContext, event: E, tx: Db) => Promise<void>;

const handlers: { [K in DomainEventName]?: EventHandler<any>[] } = {};

export type ExtractEvent<N extends DomainEventName> = Extract<DomainEvent, { name: N }>;

export function subscribe<N extends DomainEventName>(eventName: N, handler: EventHandler<ExtractEvent<N>>): void {
  if (!handlers[eventName]) {
    handlers[eventName] = [];
  }
  handlers[eventName]!.push(handler as EventHandler<any>);
}

export async function publish<E extends DomainEvent>(ctx: AuthedContext, event: E, tx: Db): Promise<void> {
  const registered = handlers[event.name] as EventHandler<E>[] | undefined;
  if (!registered || registered.length === 0) return;
  for (const handler of registered) {
    await handler(ctx, event, tx);
  }
}

export function clearSubscriptions(): void {
  for (const key of Object.keys(handlers)) {
    delete handlers[key as DomainEventName];
  }
}
