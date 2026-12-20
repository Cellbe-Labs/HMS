import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { otApi } from "../api/ot-api";
import { issuedSet, surgery, surgerySet } from "../test-fixtures";
import { SetsCard } from "./surgery-page";

describe("SetsCard", () => {
  it("records an issued sterile set used in the surgery", async () => {
    vi.spyOn(otApi, "issuedSets").mockResolvedValue([issuedSet(), issuedSet({ id: "set-2", code: "ORT-02", name: "Ortho set" })]);
    const add = vi.spyOn(otApi, "addSet").mockResolvedValue(surgery({ sets: [surgerySet()] }));
    const user = userEvent.setup();
    renderWithApp(<SetsCard surgery={surgery()} canRecord />, { permissions: ["ot.record"] });

    await screen.findByRole("option", { name: /LAP-01 Laparotomy set/ });
    await user.selectOptions(screen.getByLabelText(/Set used/), "set-1");
    await user.click(screen.getByRole("button", { name: "Record set" }));
    await vi.waitFor(() => expect(add).toHaveBeenCalledWith("s-1", "set-1", expect.any(String)));
  });

  it("asks for a set before recording, and shows why the API refused one", async () => {
    vi.spyOn(otApi, "issuedSets").mockResolvedValue([issuedSet()]);
    const add = vi.spyOn(otApi, "addSet").mockRejectedValue(new ApiError(422, { code: "SET_EXPIRED", message: "Set LAP-01: This set is past its sterile date.", details: null }));
    const user = userEvent.setup();
    renderWithApp(<SetsCard surgery={surgery()} canRecord />, { permissions: ["ot.record"] });

    await user.click(await screen.findByRole("button", { name: "Record set" }));
    expect(await screen.findByText("Choose a set")).toBeInTheDocument();
    expect(add).not.toHaveBeenCalled();
    await screen.findByRole("option", { name: /LAP-01/ });
    await user.selectOptions(screen.getByLabelText(/Set used/), "set-1");
    await user.click(screen.getByRole("button", { name: "Record set" }));
    expect(await screen.findByText(/past its sterile date/)).toBeInTheDocument();
  });

  it("shows the sets used, read-only after completion", () => {
    const issued = vi.spyOn(otApi, "issuedSets");
    renderWithApp(<SetsCard surgery={surgery({ status: "COMPLETED", sets: [surgerySet()] })} canRecord />, { permissions: ["ot.record"] });
    expect(screen.getByText("LAP-01")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record set" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove set" })).not.toBeInTheDocument();
    expect(issued).not.toHaveBeenCalled();
  });
});
