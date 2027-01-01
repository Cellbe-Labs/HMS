import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { radiologyApi } from "../api/radiology-api";
import { draftReport, radiologyOrder } from "../test-fixtures";
import { RadiologyReportPrintPage } from "./report-print-page";

vi.mock("@/features/settings", () => ({ useHospital: () => ({ isPending: false, isError: false, data: { name: "Test Hospital" } }) }));

beforeEach(() => vi.restoreAllMocks());

describe("RadiologyReportPrintPage", () => {
  it("prints a released report with findings and impression", async () => {
    const report = { ...draftReport, status: "FINAL" as const, verifiedBy: { id: "r2", name: "Dr Rao" }, verifiedAt: "2026-12-06T06:00:00.000Z" };
    vi.spyOn(radiologyApi, "getOrder").mockResolvedValue(radiologyOrder({ status: "VERIFIED", report }));
    renderWithApp(<RadiologyReportPrintPage orderId="rad-1" />, { permissions: ["radiology.read"] });
    expect(await screen.findByText("Lungs clear.")).toBeInTheDocument();
    expect(screen.getByText("Normal chest radiograph.")).toBeInTheDocument();
  });

  it("refuses to print a draft", async () => {
    vi.spyOn(radiologyApi, "getOrder").mockResolvedValue(radiologyOrder({ status: "REPORTED", report: draftReport }));
    renderWithApp(<RadiologyReportPrintPage orderId="rad-1" />, { permissions: ["radiology.read"] });
    expect(await screen.findByText("Only a verified report can be printed.")).toBeInTheDocument();
    expect(screen.queryByText("Lungs clear.")).not.toBeInTheDocument();
  });
});
