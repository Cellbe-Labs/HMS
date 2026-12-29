// Response types for the purchase, goods-received, indent and vendor-return endpoints.
// Each matches the schema of the same name in openapi.yaml; the service mappers return them.

export interface PersonRefResponse { id: string; name: string | null }
export interface SupplierRefResponse { id: string; name: string }
export interface ItemRefResponse { id: string; code: string; name: string; unit: string; quantityOnHand: number }

// Response type PurchaseOrderSummary
export interface PurchaseOrderSummary {
  id: string; poNumber: string; supplier: SupplierRefResponse; status: string; expectedDate: string | null;
  subtotalMinor: number; taxMinor: number; totalMinor: number; lineCount: number;
  createdBy: PersonRefResponse | null; createdAt: Date; version: number;
}

// Response type PurchaseOrderDetail
export interface PurchaseOrderResponse {
  id: string; poNumber: string; supplier: SupplierRefResponse; status: string; expectedDate: string | null; notes: string | null;
  subtotalMinor: number; taxMinor: number; totalMinor: number;
  createdBy: PersonRefResponse | null; createdAt: Date;
  submittedBy: PersonRefResponse | null; submittedAt: Date | null;
  approvedBy: PersonRefResponse | null; approvedAt: Date | null;
  rejectedBy: PersonRefResponse | null; rejectedAt: Date | null; rejectionReason: string | null;
  cancelledBy: PersonRefResponse | null; cancelledAt: Date | null; cancelReason: string | null;
  version: number;
  lines: {
    id: string; item: ItemRefResponse; quantityOrdered: number; quantityReceived: number; quantityOpen: number;
    unitRateMinor: number; taxRateBasisPoints: number; lineSubtotalMinor: number; lineTaxMinor: number; lineTotalMinor: number;
  }[];
  receipts: { id: string; purchaseNumber: string; receivedAt: Date; totalMinor: number }[];
}

// Response type VendorReturnSummary
export interface VendorReturnSummary {
  id: string; returnNumber: string; supplier: SupplierRefResponse; reason: string; note: string | null;
  totalMinor: number; returnedAt: Date; lineCount: number;
}

// Response type VendorReturnDetail
export interface VendorReturnResponse {
  id: string; returnNumber: string; supplier: SupplierRefResponse; reason: string; note: string | null;
  totalMinor: number; returnedAt: Date; returnedBy: PersonRefResponse | null;
  lines: {
    id: string; item: ItemRefResponse; batchId: string; batchNumber: string | null; expiryDate: string | null;
    quantity: number; unitCostMinor: number; lineTotalMinor: number;
  }[];
}

// Response type PurchaseSummary
export interface PurchaseSummaryResponse {
  id: string; purchaseNumber: string; supplier: SupplierRefResponse; supplierInvoiceNumber: string | null;
  invoiceDate: string | null; receivedAt: Date; totalMinor: number; note: string | null; lineCount: number;
}

// Response type PurchaseDetail
export interface PurchaseResponse {
  id: string; purchaseNumber: string; supplier: SupplierRefResponse; supplierInvoiceNumber: string | null;
  invoiceDate: string | null; receivedAt: Date; totalMinor: number; note: string | null;
  purchaseOrderId: string | null; purchaseOrder: { id: string; poNumber: string } | null;
  receivedBy: PersonRefResponse | null;
  lines: {
    id: string; item: ItemRefResponse; batchNumber: string | null; expiryDate: string | null;
    quantity: number; unitCostMinor: number; lineTotalMinor: number;
  }[];
}

// Response type IndentSummary
export interface IndentSummaryResponse {
  id: string; indentNumber: string; status: string; note: string | null; requestedAt: Date; requestedBy: string;
  lastIssuedAt: Date | null; cancelledAt: Date | null; version: number;
  department: { id: string; name: string | null }; requestedByName: string | null; lineCount: number;
}

// Response type IndentDetail
export interface IndentResponse extends Omit<IndentSummaryResponse, 'lineCount'> {
  lines: { id: string; item: ItemRefResponse; quantityRequested: number; quantityIssued: number; quantityRemaining: number }[];
}
