import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { patientsApi } from "@/features/patients";
import { renderWithApp } from "@/shared/test/render";
import { bedsApi } from "../api/beds-api";
import { reservationFormSchema } from "../schemas/beds-schemas";
import { mockBedSummaryFree, mockReservation } from "../test-fixtures";
import { ReservationsPage } from "./reservations-page";

const page = (rows = [mockReservation()]) => ({ data: rows, meta: { page: 1, pageSize: 25, total: rows.length } });

describe("reservationFormSchema", () => {
  it("sends no bed for 'any bed of this type' and no expiry when left empty", () => {
    const out = reservationFormSchema.parse({ patientId: "p", bedType: "PRIVATE", bedId: "", plannedDate: "2099-01-10", expiresAt: "", reason: "Surgery" });
    expect(out).toEqual({ patientId: "p", bedType: "PRIVATE", bedId: null, plannedDate: "2099-01-10", expiresAt: null, reason: "Surgery" });
  });

  it("needs a planned date and a reason", () => {
    const res = reservationFormSchema.safeParse({ patientId: "p", bedType: "GENERAL", bedId: "", plannedDate: "", expiresAt: "", reason: " " });
    expect(res.success).toBe(false);
  });
});

describe("ReservationsPage", () => {
  it("lists held beds with a status word", async () => {
    vi.spyOn(bedsApi, "listReservations").mockResolvedValue(page());
    renderWithApp(<ReservationsPage />, { permissions: ["beds.read"] });
    expect(await screen.findByText("Asha Patel")).toBeInTheDocument();
    expect(screen.getByText("G-01")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Held")).toBeInTheDocument();
    expect(bedsApi.listReservations).toHaveBeenCalledWith(expect.objectContaining({ status: "HELD", sort: "plannedDate" }));
    // Without beds.reserve, no reserve or release buttons.
    expect(screen.queryByRole("button", { name: "Reserve bed" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Release" })).not.toBeInTheDocument();
  });

  it("releases a hold on the version it loaded", async () => {
    vi.spyOn(bedsApi, "listReservations").mockResolvedValue(page());
    const release = vi.spyOn(bedsApi, "releaseReservation").mockResolvedValue({ data: mockReservation({ status: "RELEASED" }) });
    const user = userEvent.setup();
    renderWithApp(<ReservationsPage />, { permissions: ["beds.read", "beds.reserve"] });
    await user.click(await screen.findByRole("button", { name: "Release" }));
    await user.type(screen.getByLabelText(/Reason/), "Surgery postponed");
    await user.click(screen.getByRole("button", { name: "Release hold" }));
    expect(release).toHaveBeenCalledWith("res-1", { version: 2, reason: "Surgery postponed" });
  });

  it("reserves a chosen free bed for the picked patient", async () => {
    vi.spyOn(bedsApi, "listReservations").mockResolvedValue(page([]));
    vi.spyOn(bedsApi, "listBeds").mockResolvedValue({ data: [mockBedSummaryFree] });
    vi.spyOn(patientsApi, "search").mockResolvedValue({ data: [{ id: "pat-1", mrn: "MRN-0001", fullName: "Asha Patel", phone: "9876543210" }], page: 1, pageSize: 8, total: 1 } as never);
    vi.spyOn(patientsApi, "get").mockResolvedValue({ id: "pat-1", mrn: "MRN-0001", fullName: "Asha Patel", gender: "FEMALE" } as never);
    const reserve = vi.spyOn(bedsApi, "reserve").mockResolvedValue({ data: mockReservation() });
    const user = userEvent.setup();
    renderWithApp(<ReservationsPage />, { permissions: ["beds.read", "beds.reserve", "patients.read"] });

    await user.click(await screen.findByRole("button", { name: "Reserve bed" }));
    await user.type(screen.getByLabelText("Find the patient"), "Asha");
    await vi.waitFor(() => expect(patientsApi.search).toHaveBeenCalledWith(expect.objectContaining({ search: "Asha" })));
    await user.click(await screen.findByRole("button", { name: /Asha Patel/ }));
    await user.selectOptions(await screen.findByLabelText(/^Bed$/), mockBedSummaryFree.id);
    await user.type(screen.getByLabelText(/Planned admission date/), "2099-01-10");
    await user.type(screen.getByLabelText(/^Reason/), "Planned knee replacement");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reserve bed" }));

    await vi.waitFor(() =>
      expect(reserve).toHaveBeenCalledWith(
        { patientId: "pat-1", bedType: "GENERAL", bedId: mockBedSummaryFree.id, plannedDate: "2099-01-10", expiresAt: null, reason: "Planned knee replacement" },
        expect.any(String),
      ),
    );
  });
});
