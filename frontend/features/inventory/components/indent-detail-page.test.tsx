import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp, testSession } from "@/shared/test/render";
import { inventoryApi } from "../api/inventory-api";
import type { IndentDetail } from "../types";
import { IndentDetailPage } from "./indent-detail-page";

const indent: IndentDetail = {
  id: "ind-1",
  indentNumber: "IND-0001",
  department: { id: "dep-1", name: "Ward A" },
  status: "REQUESTED",
  note: null,
  requestedAt: "2026-12-01T04:30:00Z",
  requestedBy: "someone-else",
  requestedByName: "Nurse Lata",
  lastIssuedAt: null,
  cancelledAt: null,
  version: 1,
  lines: [{ id: "l1", item: { id: "item-1", code: "GAUZE-10", name: "Gauze swab 10 cm", unit: "pack", quantityOnHand: 40 }, quantityRequested: 5, quantityIssued: 0, quantityRemaining: 5 }],
};

async function renderAs(permissions: string[], over: Partial<IndentDetail> = {}) {
  vi.spyOn(inventoryApi, "getIndent").mockResolvedValue({ ...indent, ...over });
  const view = renderWithApp(<IndentDetailPage indentId="ind-1" />, { permissions });
  await screen.findByRole("heading", { name: "IND-0001" });
  return view;
}

describe("IndentDetailPage cancel", () => {
  it("hides Cancel indent from an issuer without indents.create (the route needs it)", async () => {
    await renderAs(["inventory.read", "inventory.indents.issue"]);
    expect(screen.queryByRole("button", { name: /Cancel indent/ })).not.toBeInTheDocument();
  });

  it("lets a store user with both permissions cancel anyone's indent", async () => {
    await renderAs(["inventory.read", "inventory.indents.issue", "inventory.indents.create"]);
    expect(screen.getByRole("button", { name: /Cancel indent/ })).toBeInTheDocument();
  });

  it("lets a requester cancel only their own", async () => {
    const other = await renderAs(["inventory.read", "inventory.indents.create"]);
    expect(screen.queryByRole("button", { name: /Cancel indent/ })).not.toBeInTheDocument();
    other.unmount();
    await renderAs(["inventory.read", "inventory.indents.create"], { requestedBy: testSession().userId });
    expect(screen.getByRole("button", { name: /Cancel indent/ })).toBeInTheDocument();
  });
});
