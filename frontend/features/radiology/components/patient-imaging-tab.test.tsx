import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { radiologyApi } from "../api/radiology-api";
import { radiologyOrder } from "../test-fixtures";
import { PatientImagingTab } from "./patient-imaging-tab";

const page = (data: ReturnType<typeof radiologyOrder>[]) => ({ data, meta: { page: 1, pageSize: 20, total: data.length, totalPages: 1 } });

describe("PatientImagingTab", () => {
  it("lists the patient's studies, read-only, with the status in words", async () => {
    const list = vi.spyOn(radiologyApi, "listOrders").mockResolvedValue(page([radiologyOrder({ status: "VERIFIED" })]) as never);
    renderWithApp(<PatientImagingTab patientId="patient-1" />, { permissions: ["radiology.read"] });
    expect(await screen.findByRole("link", { name: "RAD-2026-000001" })).toHaveAttribute("href", "/radiology/orders/rad-1");
    expect(screen.getByText("X-ray chest PA view")).toBeInTheDocument();
    expect(screen.getByText("Released")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open images/ })).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ patientId: "patient-1", sort: "-createdAt" }));
    expect(screen.queryByRole("button", { name: /Order imaging|Save|Verify/ })).not.toBeInTheDocument();
  });

  it("says so when there are no studies", async () => {
    vi.spyOn(radiologyApi, "listOrders").mockResolvedValue(page([]) as never);
    renderWithApp(<PatientImagingTab patientId="patient-1" />, { permissions: ["radiology.read"] });
    expect(await screen.findByText("No imaging studies for this patient yet.")).toBeInTheDocument();
  });
});
