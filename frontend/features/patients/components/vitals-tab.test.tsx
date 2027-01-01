import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import { VitalsTab } from "./vitals-tab";

describe("VitalsTab next patient", () => {
  it("offers a link to the next patient after vitals are saved", async () => {
    vi.spyOn(patientsApi, "listVitals").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0 } } as never);
    vi.spyOn(patientsApi, "recordVitals").mockResolvedValue({} as never);
    renderWithApp(<VitalsTab patientId="p-1" recordOnOpen next={{ href: "/ipd/adm-2?tab=vitals" }} />, { permissions: ["patients.vitals.record"] });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Pulse/), "80");
    expect(screen.queryByRole("link", { name: "Next patient" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save vitals" }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Next patient" })).toHaveAttribute("href", "/ipd/adm-2?tab=vitals"));
  });
});
