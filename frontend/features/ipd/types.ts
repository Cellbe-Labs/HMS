import type { components } from '@/shared/api/openapi';

export type IpdAdmissionSummary = components['schemas']['IpdAdmissionSummary'];
export type IpdAdmissionsSummaryResponse = components['schemas']['IpdAdmissionsSummaryResponse'];
export type IpdAdmissionDetail = components['schemas']['IpdAdmissionDetail'];
export type CreateIpdAdmissionInput = components['schemas']['CreateIpdAdmissionInput'];
export type TransferIpdBedInput = components['schemas']['TransferIpdBedInput'];
export type IpdNoteDetail = components['schemas']['IpdNoteDetail'];
export type CreateIpdNoteInput = components['schemas']['CreateIpdNoteInput'];
export type MarkIpdDoseErrorInput = components['schemas']['MarkIpdDoseErrorInput'];
export type MarkIpdNoteErrorInput = components['schemas']['MarkIpdNoteErrorInput'];
export type IpdMedicationOrderDetail = components['schemas']['IpdMedicationOrderDetail'];
export type IpdMedicationDoseDetail = components['schemas']['IpdMedicationDoseDetail'];
export type CreateIpdMedicationOrderInput = components['schemas']['CreateIpdMedicationOrderInput'];
export type StopIpdMedicationOrderInput = components['schemas']['StopIpdMedicationOrderInput'];
export type RecordIpdMedicationDoseInput = components['schemas']['RecordIpdMedicationDoseInput'];
export type IpdRunningBillDetail = components['schemas']['IpdRunningBillDetail'];
export type IpdDischargeSummaryDetail = components['schemas']['IpdDischargeSummaryDetail'];
export type CreateIpdDischargeSummaryInput =
  components['schemas']['CreateIpdDischargeSummaryInput'];
export type DischargeIpdAdmissionInput = components['schemas']['DischargeIpdAdmissionInput'];
export type IpdAdmissionEstimate = components['schemas']['IpdAdmissionEstimate'];
export interface AdmissionEstimateQuery {
  bedType: 'GENERAL' | 'SEMI_PRIVATE' | 'PRIVATE' | 'ICU';
  days: number;
  packageId?: string;
}

export type IpdAdmissionStatus = 'ADMITTED' | 'DISCHARGED';
export type IpdDischargeDisposition = components['schemas']['IpdDischargeDisposition'];
export const DISCHARGE_DISPOSITION_LABELS: Record<IpdDischargeDisposition, string> = {
  NORMAL: 'Normal discharge',
  LAMA: 'LAMA (Left Against Medical Advice)',
  REFERRED_OUT: 'Referred out',
  DECEASED: 'Deceased',
};
export type IpdNoteKind = 'ROUND' | 'PROGRESS' | 'NURSING';
export type IpdDoseStatus = 'GIVEN' | 'HELD' | 'MISSED';

// The few package fields the estimate screen shows.
export type EstimatePackageOption = Pick<
  components['schemas']['BillingPackage'],
  'id' | 'code' | 'name' | 'priceMinor'
>;
