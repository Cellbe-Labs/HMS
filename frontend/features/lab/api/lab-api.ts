import { apiRequest, apiUrl, type Page } from "@/shared/lib/api-client";
import type {
  CancelOrderForm,
  CollectSampleForm,
  CorrectResultForm,
  CreateWalkInOrderForm,
  EnterResultsForm,
  LabPackageForm,
  LabTestForm,
  toOutsourceBody,
  toReceiveBody,
} from "../schemas/lab-schemas";
import type {
  LabOrderDetail,
  LabOrderReport,
  LabOrdersQuery,
  LabOrderSummary,
  LabPackage,
  LabPackagesQuery,
  LabTestDetail,
  LabTestsQuery,
  LabTestSummary,
} from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;

export const labApi = {
  // Test Master
  listTests: (query: LabTestsQuery) =>
    apiRequest<Page<LabTestSummary>>("/lab/tests", { query: { ...query } }),

  getTest: (id: string) =>
    apiRequest<{ data: LabTestDetail }>(`/lab/tests/${id}`).then(unwrap),

  createTest: (body: LabTestForm, idempotencyKey?: string) =>
    apiRequest<{ data: LabTestDetail }>("/lab/tests", {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  updateTest: (id: string, body: Partial<LabTestForm> & { version: number }) =>
    apiRequest<{ data: LabTestDetail }>(`/lab/tests/${id}`, {
      method: "PATCH",
      body,
    }).then(unwrap),

  // Orders & Flow
  listOrders: (query: LabOrdersQuery) =>
    apiRequest<Page<LabOrderSummary>>("/lab/orders", { query: { ...query } }),

  getOrder: (id: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}`).then(unwrap),

  createOrder: (body: CreateWalkInOrderForm, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>("/lab/orders", {
      method: "POST",
      body: {
        ...body,
        source: body.source ?? "WALK_IN",
      },
      idempotencyKey,
    }).then(unwrap),

  cancelOrder: (id: string, body: CancelOrderForm & { version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/cancel`, {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  collectSample: (id: string, body: CollectSampleForm & { version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/collect`, {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  enterResults: (id: string, body: EnterResultsForm & { version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/results`, {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  verifyOrder: (id: string, version: number, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/verify`, {
      method: "POST",
      body: { version },
      idempotencyKey,
    }).then(unwrap),

  correctResult: (id: string, body: CorrectResultForm & { version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/correct`, {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  // Outsourced tests
  outsource: (id: string, body: ReturnType<typeof toOutsourceBody> & { version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/outsource`, {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  receiveOutsourced: (id: string, body: ReturnType<typeof toReceiveBody> & { version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/outsource/receive`, {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  uploadOutsideReport: (id: string, itemId: string, file: File, idempotencyKey?: string) => {
    const form = new FormData();
    form.set("file", file);
    return apiRequest<{ data: LabOrderDetail }>(`/lab/orders/${id}/items/${itemId}/outside-report`, { method: "POST", body: form, idempotencyKey }).then(unwrap);
  },

  // Opened by the browser in a new tab, so it is a URL rather than a request.
  outsideReportUrl: (id: string, itemId: string) => apiUrl(`/lab/orders/${id}/items/${itemId}/outside-report`),

  listOrderReports: (id: string) => apiRequest<{ data: LabOrderReport[] }>(`/lab/orders/${id}/reports`).then(unwrap),
  uploadOrderReport: (id: string, file: File, idempotencyKey?: string) => {
    const form = new FormData();
    form.set("file", file);
    return apiRequest<{ data: LabOrderReport[] }>(`/lab/orders/${id}/reports`, { method: "POST", body: form, idempotencyKey }).then(unwrap);
  },
  orderReportUrl: (id: string, reportId: string) => apiUrl(`/lab/orders/${id}/reports/${reportId}`),

  // Packages / panels
  listPackages: (query: LabPackagesQuery) =>
    apiRequest<Page<LabPackage>>("/lab/packages", { query: { ...query } }),

  getPackage: (id: string) =>
    apiRequest<{ data: LabPackage }>(`/lab/packages/${id}`).then(unwrap),

  createPackage: (body: LabPackageForm, idempotencyKey?: string) =>
    apiRequest<{ data: LabPackage }>("/lab/packages", {
      method: "POST",
      body,
      idempotencyKey,
    }).then(unwrap),

  updatePackage: (id: string, body: Partial<Omit<LabPackageForm, "serviceId">> & { version: number }) =>
    apiRequest<{ data: LabPackage }>(`/lab/packages/${id}`, {
      method: "PATCH",
      body,
    }).then(unwrap),
};

