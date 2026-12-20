import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import { PatientCountStat, RecentPatientsCard } from "./patient-home-cards";

const page = { data: [], meta: { page: 1, pageSize: 1, total: 4210, totalPages: 4210 } };

describe("PatientCountStat", () => {
  it("is not shown to an entry role", () => {
    const search = vi.spyOn(patientsApi, "search").mockResolvedValue(page);
    renderWithApp(<PatientCountStat />, { permissions: ["patients.read", "patients.create"] });
    expect(screen.queryByText("Patients")).not.toBeInTheDocument();
    expect(search).not.toHaveBeenCalled();
  });

  it.each([["reports.read"], ["mis.read"]])("shows the hospital's total with %s", async (permission) => {
    vi.spyOn(patientsApi, "search").mockResolvedValue(page);
    renderWithApp(<PatientCountStat />, { permissions: ["patients.read", permission] });
    expect(await screen.findByText("Registered in total")).toBeInTheDocument();
  });
});

describe("RecentPatientsCard", () => {
  it("is for the desks that register patients", async () => {
    vi.spyOn(patientsApi, "search").mockResolvedValue(page);
    renderWithApp(<RecentPatientsCard />, { permissions: ["patients.read", "patients.create"] });
    expect(await screen.findByText("Recently registered")).toBeInTheDocument();
  });

  it("is not shown to a role that only reads patients", () => {
    const search = vi.spyOn(patientsApi, "search").mockResolvedValue(page);
    renderWithApp(<RecentPatientsCard />, { permissions: ["patients.read"] });
    expect(screen.queryByText("Recently registered")).not.toBeInTheDocument();
    expect(search).not.toHaveBeenCalled();
  });
});
