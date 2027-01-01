import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { pharmacyApi } from "./api/pharmacy-api";
import { SaleReturnPage } from "./components/sale-return-page";
import { mockSaleDetail } from "./test-fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("SaleReturnPage", () => {
  it("does not offer a return on a cancelled sale", async () => {
    vi.spyOn(pharmacyApi, "getSale").mockResolvedValue({ ...mockSaleDetail, status: "CANCELLED" });
    renderWithApp(<SaleReturnPage saleId="sale-1" />, { permissions: ["pharmacy.returns.create"] });
    expect(await screen.findByText(/was cancelled/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record return" })).not.toBeInTheDocument();
  });

  it("disables the return when every line is already returned", async () => {
    vi.spyOn(pharmacyApi, "getSale").mockResolvedValue({ ...mockSaleDetail, lines: mockSaleDetail.lines.map((l) => ({ ...l, returnedQuantity: l.quantity })) });
    renderWithApp(<SaleReturnPage saleId="sale-1" />, { permissions: ["pharmacy.returns.create"] });
    expect(await screen.findByText(/Everything on this sale has been returned/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record return" })).toBeDisabled();
  });
});
