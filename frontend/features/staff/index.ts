// Public API of the staff feature. Other code imports only from here.
export { StaffPage } from "./components/staff-page";
export { StaffProfilePage } from "./components/staff-profile-page";
export { LinkedStaffCard } from "./components/linked-staff-card";
export { MyStaffProfile } from "./components/my-staff-profile";
export { StaffCountStat } from "./components/staff-count-stat";
export { DoctorPicker } from "./components/doctor-picker";
export { useStaffList, useStaffMember, useMyStaffProfile } from "./hooks/use-staff";
export type { StaffMember, StaffProfile } from "./types";
