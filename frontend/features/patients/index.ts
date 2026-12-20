// Public API of the patients feature. Other code imports only from here.
export { PatientsPage } from "./components/patients-page";
export { RegisterPatientPage } from "./components/register-patient-page";
export { PatientProfilePage, type PatientTab } from "./components/patient-profile-page";
export { QuickActionLink } from "./components/quick-action-link";
export { PatientHeader } from "./components/patient-header";
export { PatientPicker, type PickedPatient } from "./components/patient-picker";
export { FindPatientButton } from "./components/find-patient-button";
export { PatientCardPage } from "./components/patient-card-page";
export { WristbandPage } from "./components/wristband-page";
export { ConsentPrintPage } from "./components/consent-print-page";
export { DuplicatesPage } from "./components/duplicates-page";
export { MergePatientsPage } from "./components/merge-patients-page";
export { categoryTag, CATEGORY_LABELS } from "./labels";
export { PatientCountStat, RecentPatientsCard } from "./components/patient-home-cards";
export { usePatient, usePatientSearch } from "./hooks/use-patients";
export { patientsApi } from "./api/patients-api";
export type { Patient, PatientCategory, PatientSummary, TimelineEvent } from "./types";
export type { TimelineSource, TimelineSourceProps } from "./components/timeline-tab";
