import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { pantryApi } from "../api/diet-api";
import { pantryContext, pantryItem, pantryOrder } from "../test-fixtures";
import { PantryOrderForm } from "./new-pantry-order-page";

const items = [pantryItem(), pantryItem({ id: "item-soap", code: "SOAP", name: "Soap", category: "TOILETRY", priceMinor: 3000, taxName: null, taxRateBasisPoints: 0 })];

describe("PantryOrderForm", () => {
  it("places an order with the quantities typed and shows the total with tax", async () => {
    const place = vi.spyOn(pantryApi, "placeOrder").mockResolvedValue(pantryOrder());
    const onPlaced = vi.fn();
    renderWithApp(<PantryOrderForm context={pantryContext()} items={items} onPlaced={onPlaced} />, { permissions: ["diet.pantry.order"] });
    const user = userEvent.setup();
    expect(screen.getByText("Peanuts")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Quantity of Tea"), "2");
    expect(screen.getByText(/42\.00/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Place order" }));
    await vi.waitFor(() => expect(onPlaced).toHaveBeenCalled());
    expect(place).toHaveBeenCalledWith("adm-1", { orderedFor: "PATIENT", lines: [{ itemId: "item-tea", quantity: 2 }], notes: null, dietOverride: false, dietOverrideReason: null }, expect.any(String));
  });

  it("asks for at least one item", async () => {
    const place = vi.spyOn(pantryApi, "placeOrder");
    renderWithApp(<PantryOrderForm context={pantryContext()} items={items} />, { permissions: ["diet.pantry.order"] });
    await userEvent.setup().click(screen.getByRole("button", { name: "Place order" }));
    expect(await screen.findByText("Add at least one item")).toBeInTheDocument();
    expect(place).not.toHaveBeenCalled();
  });

  it("blocks patient food under nil by mouth but allows toiletries", async () => {
    renderWithApp(<PantryOrderForm context={pantryContext({ diet: { dietName: "NBM", nilByMouth: true, needs: [] } })} items={items} />, { permissions: ["diet.pantry.order"] });
    expect(screen.getByText("Patient is nil by mouth")).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity of Tea")).toBeDisabled();
    expect(screen.getByLabelText("Quantity of Soap")).toBeEnabled();
  });

  it("needs a reason to order outside the diet", async () => {
    const place = vi.spyOn(pantryApi, "placeOrder").mockResolvedValue(pantryOrder());
    renderWithApp(<PantryOrderForm context={pantryContext({ diet: { dietName: "Diabetic", nilByMouth: false, needs: ["SUGAR_FREE"] } })} items={items} />, { permissions: ["diet.pantry.order"] });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Quantity of Tea"), "1");
    expect(screen.getByText("Outside the patient's diet")).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Order anyway/));
    await user.click(screen.getByRole("button", { name: "Place order" }));
    expect(await screen.findByText("Give the reason for ordering outside the diet")).toBeInTheDocument();
    expect(place).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Reason/), "Doctor allowed");
    await user.click(screen.getByRole("button", { name: "Place order" }));
    await vi.waitFor(() => expect(place).toHaveBeenCalled());
    expect(place.mock.calls[0]![1]).toMatchObject({ dietOverride: true, dietOverrideReason: "Doctor allowed" });
  });
});
