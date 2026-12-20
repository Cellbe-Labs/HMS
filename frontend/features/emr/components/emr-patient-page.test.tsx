import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { emrApi } from "../api/emr-api";
import { summary } from "../test-fixtures";
import { EmrPatientPage } from "./emr-patient-page";

describe("EmrPatientPage", () => {
  it("shows released imaging reports with a critical finding in words", async () => {
    vi.spyOn(emrApi, "listProblems").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } } as never);
    vi.spyOn(emrApi, "summary").mockResolvedValue(
      summary({
        imagingReports: [
          { orderId: "r1", accessionNumber: "RAD-000001", studyName: "CT brain", modality: "CT", bodyPart: null, impression: "Acute subdural haematoma.", critical: true, verifiedAt: "2026-12-03T04:30:00Z", addendumCount: 1 },
        ],
      }),
    );
    renderWithApp(<EmrPatientPage patientId="patient-1" />, { permissions: ["emr.read"] });
    expect(await screen.findByText("Recent imaging reports")).toBeInTheDocument();
    expect(screen.getByText("Acute subdural haematoma.")).toBeInTheDocument();
    expect(screen.getByText("Critical finding")).toBeInTheDocument();
    expect(screen.getByText("1 addendum")).toBeInTheDocument();
  });

  it("says imaging is unavailable when radiology could not be read", async () => {
    vi.spyOn(emrApi, "listProblems").mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } } as never);
    vi.spyOn(emrApi, "summary").mockResolvedValue(summary({ imagingReports: null, admissions: [] }));
    renderWithApp(<EmrPatientPage patientId="patient-1" />, { permissions: ["emr.read"] });
    const card = (await screen.findByText("Recent imaging reports")).closest("section")!;
    expect(card).toHaveTextContent("Not available");
  });
});
