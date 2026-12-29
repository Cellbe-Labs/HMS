import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { DoctorsAvailablePage } from "./doctors-available-page";

vi.mock("@/features/appointments", () => ({ DoctorsTodayList: ({ date }: { date: string }) => <p>Doctors on {date}</p> }));

describe("DoctorsAvailablePage", () => {
  it("shows today's doctors under its own heading", () => {
    renderWithApp(<DoctorsAvailablePage />, { permissions: ["appointments.read"] });
    expect(screen.getByRole("heading", { name: "Doctors available" })).toBeInTheDocument();
    expect(screen.getByText(/^Doctors on \d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
  });
});
