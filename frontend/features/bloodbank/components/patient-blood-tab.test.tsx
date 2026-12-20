import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { bloodbankApi } from "../api/bloodbank-api";
import { bloodRequest } from "../test-fixtures";
import { PatientBloodTab } from "./patient-blood-tab";

const page = (data: ReturnType<typeof bloodRequest>[]) => ({ data, meta: { page: 1, pageSize: 20, total: data.length, totalPages: 1 } });

describe("PatientBloodTab", () => {
  it("lists the patient's blood requests with the bags issued and any reaction", async () => {
    const list = vi.spyOn(bloodbankApi, "listRequests").mockResolvedValue(
      page([
        bloodRequest({
          status: "FULFILLED",
          unitsIssued: 2,
          issuedUnits: [
            { id: "u1", bagNumber: "BAG-101", bloodGroup: "A_POS", component: "PRBC", issuedAt: "2026-12-06T05:00:00Z", issuedByName: "Meena", billId: "b1", chargeNote: null },
            { id: "u2", bagNumber: "BAG-102", bloodGroup: "A_POS", component: "PRBC", issuedAt: "2026-12-06T05:10:00Z", issuedByName: "Meena", billId: "b1", chargeNote: null },
          ],
          reactions: [{ id: "r1", unitId: "u1", bagNumber: "BAG-101", reaction: "Fever", severity: "MILD", occurredAt: "2026-12-06T06:00:00Z", note: null }],
        }),
      ]) as never,
    );
    renderWithApp(<PatientBloodTab patientId="patient-1" />, { permissions: ["bloodbank.read"] });
    expect(await screen.findByText("BR-2026-000001")).toBeInTheDocument();
    expect(screen.getByText("BAG-101, BAG-102")).toBeInTheDocument();
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    expect(screen.getByText("Issued")).toBeInTheDocument();
    expect(screen.getByText("1 reaction")).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ patientId: "patient-1" }));
    expect(screen.queryByRole("button", { name: /Request blood|Issue/ })).not.toBeInTheDocument();
  });

  it("says so when there are none", async () => {
    vi.spyOn(bloodbankApi, "listRequests").mockResolvedValue(page([]) as never);
    renderWithApp(<PatientBloodTab patientId="patient-1" />, { permissions: ["bloodbank.read"] });
    expect(await screen.findByText("No blood requests for this patient yet.")).toBeInTheDocument();
  });
});
