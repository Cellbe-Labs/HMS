import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { ReportIncidentPage } from "./report-incident-page";

describe("ReportIncidentPage", () => {
  it("offers adding a patient to a role that can look patients up", () => {
    renderWithApp(<ReportIncidentPage />, { permissions: ["quality.incidents.report", "patients.read"] });
    expect(screen.getByRole("button", { name: "Add a patient" })).toBeInTheDocument();
  });

  it("hides the patient picker without patients.read", () => {
    renderWithApp(<ReportIncidentPage />, { permissions: ["quality.incidents.report"] });
    expect(screen.queryByRole("button", { name: "Add a patient" })).not.toBeInTheDocument();
    expect(screen.getByText("Mention the patient in the description.")).toBeInTheDocument();
  });
});
