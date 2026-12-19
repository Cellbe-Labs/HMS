import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { otApi } from "../api/ot-api";
import { surgery, surgeryItem } from "../test-fixtures";
import { ItemsCard } from "./surgery-page";

describe("ItemsCard", () => {
  it("adds an implant with its serial and price in paise", async () => {
    const user = userEvent.setup();
    const add = vi.spyOn(otApi, "addItem").mockResolvedValue(surgery({ items: [surgeryItem()] }));
    renderWithApp(<ItemsCard surgery={surgery()} canRecord />, { permissions: ["ot.record"] });

    await user.selectOptions(screen.getByLabelText("Kind"), "IMPLANT");
    await user.type(screen.getByLabelText(/Code/), "imp-mesh");
    await user.type(screen.getByLabelText(/^Name/), "Prolene mesh");
    await user.type(screen.getByLabelText(/Price per unit/), "2500");
    await user.type(screen.getByLabelText("Implant serial"), "SN-9");
    await user.click(screen.getByRole("button", { name: "Add item" }));

    await vi.waitFor(() =>
      expect(add).toHaveBeenCalledWith("s-1", expect.objectContaining({ kind: "IMPLANT", code: "IMP-MESH", quantity: 1, unitPriceMinor: 250000, implantSerial: "SN-9" }), expect.any(String)),
    );
  });

  it("shows why a line was not charged, and no edits after completion", () => {
    renderWithApp(<ItemsCard surgery={surgery({ status: "COMPLETED", items: [surgeryItem({ chargeNote: "Patient not admitted: bill at the counter." })] })} canRecord />, { permissions: ["ot.record"] });
    expect(screen.getByText("Patient not admitted: bill at the counter.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add item" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove item" })).not.toBeInTheDocument();
  });
});
