import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { inventoryApi } from "../api/inventory-api";
import { LowStockStat } from "./low-stock-stat";

const page = { data: [], meta: { page: 1, pageSize: 1, total: 3, totalPages: 3 } };

describe("LowStockStat", () => {
  it("is not shown to a ward that only raises indents", () => {
    const list = vi.spyOn(inventoryApi, "listItems").mockResolvedValue(page);
    renderWithApp(<LowStockStat />, { permissions: ["inventory.read", "inventory.indents.create"] });
    expect(screen.queryByText("Low stock")).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it.each([["inventory.purchases.create"], ["inventory.po.approve"]])("shows what to reorder with %s", async (permission) => {
    vi.spyOn(inventoryApi, "listItems").mockResolvedValue(page);
    renderWithApp(<LowStockStat />, { permissions: ["inventory.read", permission] });
    expect(await screen.findByText("Store items to reorder")).toBeInTheDocument();
  });
});
