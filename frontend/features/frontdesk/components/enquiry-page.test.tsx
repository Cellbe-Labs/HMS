import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { frontdeskApi } from "../api/frontdesk-api";
import { EnquiryPage } from "./enquiry-page";

vi.mock("@/features/appointments", () => ({ DoctorPresencePill: () => null }));
vi.mock("@/features/patients", () => ({ PatientPicker: () => <p>Patient picker</p> }));

describe("EnquiryPage", () => {
  beforeEach(() => {
    vi.spyOn(frontdeskApi, "summary").mockResolvedValue({ freeBeds: 3, totalBeds: 10, visitorsInside: 2 });
    vi.spyOn(frontdeskApi, "beds").mockResolvedValue({ wards: [], totals: { free: 3, total: 10 } });
    vi.spyOn(frontdeskApi, "doctors").mockResolvedValue({ date: "2026-12-20", doctors: [] });
  });

  it("links the visitors card only for staff who manage visitor passes", async () => {
    const { unmount } = renderWithApp(<EnquiryPage />, { permissions: ["frontdesk.enquiry.read"] });
    expect(await screen.findByText("Visitors inside")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Visitors inside/ })).not.toBeInTheDocument();
    unmount();

    renderWithApp(<EnquiryPage />, { permissions: ["frontdesk.enquiry.read", "frontdesk.visitors.manage"] });
    expect(await screen.findByRole("link", { name: /Visitors inside/ })).toHaveAttribute("href", "/frontdesk/visitors");
  });
});
