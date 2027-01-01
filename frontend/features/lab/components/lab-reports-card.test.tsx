import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { labApi } from "../api/lab-api";
import { LabReportsCard } from "./lab-reports-card";

describe("LabReportsCard", () => {
  it("hides itself when the reports cannot load", async () => {
    vi.spyOn(labApi, "listOrderReports").mockRejectedValue(new Error("relation does not exist"));
    const { container } = renderWithApp(<LabReportsCard orderId="o1" canUpload />, { permissions: ["lab.read"] });
    await waitFor(() => expect(container.querySelector("section")).toBeNull());
  });

  it("lists saved reports", async () => {
    vi.spyOn(labApi, "listOrderReports").mockResolvedValue([
      { id: "r1", fileName: "cbc.pdf", mimeType: "application/pdf", sizeBytes: 2048, uploadedAt: "2027-01-01T05:00:00Z", uploadedBy: { id: "u", name: "Asha" } },
    ]);
    renderWithApp(<LabReportsCard orderId="o1" canUpload={false} />, { permissions: ["lab.read"] });
    expect(await screen.findByText(/cbc\.pdf/)).toBeInTheDocument();
  });
});
