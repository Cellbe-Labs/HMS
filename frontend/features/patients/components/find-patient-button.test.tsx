import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import { FindPatientButton } from "./find-patient-button";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

describe("FindPatientButton", () => {
  it("searches in a dialog on the same page and opens the chosen record", async () => {
    const search = vi.spyOn(patientsApi, "search").mockResolvedValue({
      data: [{ id: "p1", mrn: "MRN-1", fullName: "Asha Rao", gender: "FEMALE", dateOfBirth: "1990-01-01", phone: "9876543210", category: "GENERAL", city: null }],
      meta: { page: 1, pageSize: 8, total: 1 },
    } as never);
    const user = userEvent.setup();
    renderWithApp(<FindPatientButton />, { permissions: ["patients.read"] });
    expect(screen.queryByRole("link", { name: /Find patient/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Find patient" }));
    await user.type(screen.getByRole("searchbox", { name: "Find the patient" }), "Asha");
    await waitFor(() => expect(search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" })));
    await user.click(await screen.findByRole("button", { name: /Asha Rao/ }));
    expect(push).toHaveBeenCalledWith("/patients/p1");
  });
});
