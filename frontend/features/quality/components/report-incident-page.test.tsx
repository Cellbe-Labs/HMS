import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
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

  describe("when and drafts", () => {
    beforeEach(() => localStorage.clear());

    it("starts When at the current time", async () => {
      renderWithApp(<ReportIncidentPage />, { permissions: ["quality.incidents.report"] });
      await waitFor(() => expect((document.getElementById("inc-when") as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/));
    });

    it("saves a draft and brings it back", async () => {
      const user = userEvent.setup();
      const first = renderWithApp(<ReportIncidentPage />, { permissions: ["quality.incidents.report"] });
      await user.type(screen.getByLabelText(/^Description/), "Patient slipped near bed 4");
      await user.click(screen.getByRole("button", { name: "Save draft" }));
      first.unmount();
      renderWithApp(<ReportIncidentPage />, { permissions: ["quality.incidents.report"] });
      await waitFor(() => expect(screen.getByLabelText(/^Description/)).toHaveValue("Patient slipped near bed 4"));
    });
  });
});
