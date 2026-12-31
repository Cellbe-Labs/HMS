import { formatDate, formatMoney } from "@/shared/lib/format";
import type { PharmacyReportColumn, PharmacyReportFilter, PharmacyReportKey, PharmacyReportRow } from "../types";

export type ReportFilterKey = "dates" | "search" | "by" | "mode" | "days" | "patient" | "schedule";

export interface ReportDefinition {
  key: PharmacyReportKey;
  title: string;
  description: string;
  group: "Stock" | "Sales and purchases" | "Tax and compliance" | "Cash" | "Lists";
  filters: ReportFilterKey[];
  // Options for the "by" and "mode" selects.
  byOptions?: { value: string; label: string }[];
  modeOptions?: { value: string; label: string }[];
  defaults?: PharmacyReportFilter;
}

export const REPORTS: ReportDefinition[] = [
  { key: "stock-valuation", title: "Stock valuation", description: "What the shelves are worth at cost and at MRP", group: "Stock", filters: ["search", "by"], byOptions: [{ value: "medicine", label: "By medicine" }, { value: "batch", label: "By batch" }] },
  { key: "movers", title: "Fast, slow and dead stock", description: "What sells, what crawls and what has not sold in N days", group: "Stock", filters: ["mode", "days"], modeOptions: [{ value: "fast", label: "Fast moving" }, { value: "slow", label: "Slow moving" }, { value: "dead", label: "Dead stock" }], defaults: { mode: "fast", days: "90" } },
  { key: "analysis", title: "ABC and VED analysis", description: "Medicines ranked by sales value, and by how vital they are", group: "Stock", filters: ["dates", "by"], byOptions: [{ value: "abc", label: "ABC (by value)" }, { value: "ved", label: "VED (vital, essential, desirable)" }], defaults: { by: "abc" } },
  { key: "expiry-list", title: "Expiry and near-expiry list", description: "Expired and soon-to-expire batches, valued at cost and MRP", group: "Stock", filters: ["search", "days"], defaults: { days: "90" } },
  { key: "stock-statement", title: "Stock statement", description: "Quantity on hand and reorder status of every medicine", group: "Stock", filters: ["search"] },
  { key: "sales-register", title: "Sales register", description: "Invoice by invoice: patient, doctor, taxable value, GST and total", group: "Sales and purchases", filters: ["dates", "search"] },
  { key: "purchase-register", title: "Purchase register", description: "Goods received note by note, with supplier invoice", group: "Sales and purchases", filters: ["dates", "search"] },
  { key: "margin", title: "Margin", description: "Selling price against batch cost, by medicine, day or month", group: "Sales and purchases", filters: ["dates", "by"], byOptions: [{ value: "medicine", label: "By medicine" }, { value: "day", label: "By day" }, { value: "month", label: "By month" }], defaults: { by: "medicine" } },
  { key: "doctor-sales", title: "Doctor-wise sales", description: "Pharmacy sales from each doctor's prescriptions", group: "Sales and purchases", filters: ["dates"] },
  { key: "patient-ledger", title: "Patient statement", description: "Every sale and return for one patient, to print and hand over", group: "Sales and purchases", filters: ["dates", "patient"] },
  { key: "gst-hsn", title: "HSN-wise GST summary", description: "Taxable value and GST by HSN code and rate, net of returns", group: "Tax and compliance", filters: ["dates"] },
  { key: "gstr1", title: "GSTR-1 data sheet", description: "Outward supplies by rate with CGST and SGST", group: "Tax and compliance", filters: ["dates"] },
  { key: "gstr3b", title: "GSTR-3B data sheet", description: "Tax liability summary for the return", group: "Tax and compliance", filters: ["dates"] },
  { key: "scheduled", title: "Schedule H, H1, X and NDPS", description: "Scheduled drugs sold, with patient, prescriber and registration number, for the drug inspector", group: "Tax and compliance", filters: ["dates", "schedule"] },
  { key: "day-end", title: "Day-end and shift collection", description: "Sales, refunds and net for each cashier and day", group: "Cash", filters: ["dates"] },
  { key: "price-list", title: "Price list", description: "Every active medicine with its price, GST and HSN", group: "Lists", filters: ["search"] },
];

export const reportByKey = (key: string) => REPORTS.find((r) => r.key === key);

export function formatReportCell(value: string | number | null | undefined, kind: PharmacyReportColumn["kind"], currency: string) {
  if (value === null || value === undefined || value === "") return "—";
  if (kind === "money") return formatMoney(Number(value), currency);
  if (kind === "date") return formatDate(String(value), "UTC");
  if (kind === "percent") return `${value}%`;
  if (kind === "int") return Number(value).toLocaleString("en-IN");
  return String(value);
}

export const isNumericKind = (kind: PharmacyReportColumn["kind"]) => kind !== "text" && kind !== "date";

export const reportHref = (key: PharmacyReportKey, filter: PharmacyReportFilter, print = false) => {
  const q = new URLSearchParams(Object.entries(filter).flatMap(([k, v]): [string, string][] => (typeof v === "string" && v ? [[k, v]] : []))).toString();
  return `/pharmacy/reports/${key}${print ? "/print" : ""}${q ? `?${q}` : ""}`;
};

export type { PharmacyReportRow };
