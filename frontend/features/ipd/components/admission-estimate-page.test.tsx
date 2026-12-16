import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { ipdApi } from "../api/ipd-api";
import { estimateFormSchema } from "../schemas/ipd-schemas";
import type { IpdAdmissionEstimate } from "../types";
import { AdmissionEstimatePage } from "./admission-estimate-page";

const hospital = { id: "h1", name: "City Hospital", legalName: null, logoUrl: null, addressLine1: null, addressLine2: null, city: null, state: null, postalCode: null, phone: null, email: null, website: null, taxNumber: null, registrationNumber: null };
vi.mock("@/features/settings", () => ({ useHospital: () => ({ isPending: false, isError: false, data: hospital }) }));

const estimate: IpdAdmissionEstimate = {
  bedType: "PRIVATE",
  days: 4,
  dailyRateMinor: 150_000,
  taxPercent: 5,
  tariffEffectiveFrom: "2026-01-01",
  roomMinor: 600_000,
  roomTaxMinor: 30_000,
  package: { id: "pkg-1", code: "CAT", name: "Cataract surgery", priceMinor: 2_500_000, taxRateBasisPoints: 0, taxMinor: 0 },
  totalMinor: 3_130_000,
  depositSuggestedMinor: 1_570_000,
};

describe("estimateFormSchema", () => {
  it("takes whole days from 1 to 365", () => {
    expect(estimateFormSchema.parse({ bedType: "ICU", days: "3", packageId: "" })).toEqual({ bedType: "ICU", days: 3, packageId: undefined });
    expect(estimateFormSchema.safeParse({ bedType: "ICU", days: "0", packageId: "" }).success).toBe(false);
    expect(estimateFormSchema.safeParse({ bedType: "ICU", days: "2.5", packageId: "" }).success).toBe(false);
  });
});

describe("AdmissionEstimatePage", () => {
  it("asks for the estimate with the chosen package and shows the total and deposit", async () => {
    vi.spyOn(ipdApi, "listPackages").mockResolvedValue({ data: [{ id: "pkg-1", code: "CAT", name: "Cataract surgery", priceMinor: 2_500_000 }] });
    const get = vi.spyOn(ipdApi, "estimate").mockResolvedValue({ data: estimate });
    const user = userEvent.setup();
    renderWithApp(<AdmissionEstimatePage />, { permissions: ["ipd.read", "billing.read"] });

    await user.selectOptions(screen.getByLabelText(/Bed type/), "PRIVATE");
    await user.clear(screen.getByLabelText(/Expected days/));
    await user.type(screen.getByLabelText(/Expected days/), "4");
    await user.selectOptions(await screen.findByLabelText(/Package/), "pkg-1");
    await user.click(screen.getByRole("button", { name: "Make estimate" }));

    expect(get).toHaveBeenCalledWith({ bedType: "PRIVATE", days: 4, packageId: "pkg-1" });
    expect(await screen.findByText("Estimated total")).toBeInTheDocument();
    expect(screen.getByText("₹31,300.00")).toBeInTheDocument();
    expect(screen.getByText("₹15,700.00")).toBeInTheDocument();
    expect(screen.getByText("Package: Cataract surgery")).toBeInTheDocument();
  });

  it("hides packages without billing.read and shows the API's reason when there is no tariff", async () => {
    const packages = vi.spyOn(ipdApi, "listPackages");
    vi.spyOn(ipdApi, "estimate").mockRejectedValue(new Error("This bed type has no room tariff for today."));
    const user = userEvent.setup();
    renderWithApp(<AdmissionEstimatePage />, { permissions: ["ipd.read"] });
    expect(screen.queryByLabelText(/Package/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Make estimate" }));
    expect(await screen.findByText(/no room tariff/)).toBeInTheDocument();
    expect(packages).not.toHaveBeenCalled();
  });
});
