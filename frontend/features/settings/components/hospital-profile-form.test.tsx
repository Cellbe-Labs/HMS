import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { settingsApi } from "../api/settings-api";
import type { Hospital } from "../types";
import { HospitalProfilePage } from "./hospital-profile-form";

const hospital: Hospital = {
  id: "h1",
  version: 3,
  name: "City Hospital",
  legalName: "City Health Pvt Ltd",
  logoUrl: null,
  drugLicenceNumber: null,
  addressLine1: "1 MG Road",
  addressLine2: null,
  city: "Pune",
  state: "Maharashtra",
  postalCode: "411001",
  country: "IN",
  phone: "9876543210",
  email: "info@city.example",
  website: null,
  taxNumber: "27ABCDE1234F1Z5",
  registrationNumber: null,
  hfrId: null,
  timezone: "Asia/Kolkata",
  currency: "INR",
  sessionIdleMinutes: 15,
  latitude: 18.5,
  longitude: 73.8,
  geofenceRadiusMeters: 200,
  branch: null,
  updatedAt: "2026-12-01T10:00:00.000Z",
};

describe("HospitalProfilePage", () => {
  it("shows staff without edit rights the public details only, with no form", async () => {
    vi.spyOn(settingsApi, "getHospital").mockResolvedValue(hospital);
    renderWithApp(<HospitalProfilePage />);
    const details = await screen.findByRole("region", { name: "Hospital details" });
    expect(details).toHaveTextContent("City Health Pvt Ltd");
    expect(details).toHaveTextContent("1 MG Road, Pune, Maharashtra 411001");
    expect(screen.getByRole("link", { name: "9876543210" })).toHaveAttribute("href", "tel:9876543210");
    expect(details).toHaveTextContent("27ABCDE1234F1Z5");
    expect(details).not.toHaveTextContent("18.5");
    expect(screen.queryByRole("button", { name: /save/i })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hospital details" })).toBeInTheDocument();
  });

  it("shows the edit form to an admin", async () => {
    vi.spyOn(settingsApi, "getHospital").mockResolvedValue(hospital);
    renderWithApp(<HospitalProfilePage />, { permissions: ["settings.hospital.update"] });
    expect(await screen.findByRole("heading", { name: "Hospital profile" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Hospital details" })).not.toBeInTheDocument();
  });
});
