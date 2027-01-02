import { apiRequest, type Page } from "@/shared/lib/api-client";
import type { BookingBody } from "../schemas/appointment-schemas";
import type { Appointment, AppointmentSummaryResponse, AppointmentsQuery, DoctorDay, DoctorSlots, OpdSession, OpdSessionAction, QueueBoard, StatusTarget } from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;

export const appointmentsApi = {
  listDoctors: (date: string, departmentId?: string) =>
    apiRequest<{ data: DoctorDay[] }>("/appointments/doctors", { query: { date, departmentId } }).then(unwrap),
  getSlots: (doctorId: string, date: string) => apiRequest<{ data: DoctorSlots }>("/appointments/slots", { query: { doctorId, date } }).then(unwrap),
  list: (query: AppointmentsQuery) => apiRequest<Page<Appointment>>("/appointments", { query: { ...query } }),
  summary: (query: { date?: string; doctorId?: string }) => apiRequest<{ data: AppointmentSummaryResponse }>("/appointments/summary", { query }).then(unwrap),
  get: (id: string) => apiRequest<{ data: Appointment }>(`/appointments/${id}`).then(unwrap),
  // warning: plain words when the booking went ahead but needs telling (doctor not checked in yet).
  book: (body: BookingBody, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment & { warning?: string | null } }>("/appointments", { method: "POST", body, idempotencyKey }).then(unwrap),
  changeStatus: (id: string, body: { status: StatusTarget; reason: string | null; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/status`, { method: "POST", body, idempotencyKey }).then(unwrap),
  reschedule: (id: string, body: { date: string; time: string; doctorId?: string; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/reschedule`, { method: "POST", body, idempotencyKey }).then(unwrap),
  assignDoctor: (id: string, body: { doctorId: string; time?: string | null; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/assign-doctor`, { method: "POST", body, idempotencyKey }).then(unwrap),
  linkPatient: (id: string, body: { patientId: string; checkIn?: boolean; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/link-patient`, { method: "POST", body, idempotencyKey }).then(unwrap),
  queueMove: (id: string, body: { move: "FRONT" | "UP" | "DOWN"; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/queue-move`, { method: "POST", body, idempotencyKey }).then(unwrap),
  remind: (id: string, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/remind`, { method: "POST", idempotencyKey }).then(unwrap),
  // The consultation bill at the quoted fee (a draft), made once per appointment.
  collectFee: (id: string, idempotencyKey?: string) =>
    apiRequest<{ data: { billId: string; feeMinor: number; created: boolean } }>(`/appointments/${id}/collect-fee`, { method: "POST", idempotencyKey }).then(unwrap),
  setVideoLink: (id: string, body: { videoLink: string | null; version: number }) =>
    apiRequest<{ data: Appointment }>(`/appointments/${id}/video-link`, { method: "PUT", body }).then(unwrap),
  callNext: (doctorId: string, idempotencyKey?: string) =>
    apiRequest<{ data: Appointment }>("/appointments/call-next", { method: "POST", body: { doctorId }, idempotencyKey }).then(unwrap),
  queueBoard: (query: { doctorId?: string; departmentId?: string }) =>
    apiRequest<{ data: QueueBoard }>("/appointments/queue-board", { query }).then(unwrap),
  // The doctor's OPD today (decision 0025).
  myOpd: () => apiRequest<{ data: DoctorDay | null }>("/appointments/my-opd").then(unwrap),
  changeSession: (body: { doctorId: string; action: OpdSessionAction; confirm?: boolean; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: OpdSession }>("/appointments/opd-session", { method: "POST", body, idempotencyKey }).then(unwrap),
  setDelay: (body: { doctorId: string; delayMinutes: number | null; delayReason: string | null; version: number }) =>
    apiRequest<{ data: OpdSession }>("/appointments/opd-session/delay", { method: "PUT", body }).then(unwrap),
};
