import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { appointmentsApi } from "../api/appointments-api";
import { doctorDay } from "../test-fixtures";
import { DoctorPresencePill } from "./doctor-presence-pill";
import { DoctorsTodayList } from "./doctors-today";

describe("DoctorPresencePill", () => {
  it("says each presence in words", () => {
    const { rerender } = renderWithApp(<DoctorPresencePill presence="PRESENT" />);
    expect(screen.getByText("In")).toBeInTheDocument();
    rerender(<DoctorPresencePill presence="NOT_IN_YET" />);
    expect(screen.getByText("Not in yet")).toBeInTheDocument();
    rerender(<DoctorPresencePill presence="LEFT" />);
    expect(screen.getByText("Left for the day")).toBeInTheDocument();
    rerender(<DoctorPresencePill presence="ON_LEAVE" />);
    expect(screen.getByText("On leave")).toBeInTheDocument();
  });

  it("shows nothing on other days", () => {
    const { container } = renderWithApp(<DoctorPresencePill presence={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("DoctorsTodayList", () => {
  it("lists today's doctors with presence and booked count", async () => {
    vi.spyOn(appointmentsApi, "listDoctors").mockResolvedValue([
      doctorDay({ presence: "PRESENT", booked: 4, walkIns: 1 }),
      doctorDay({ id: "doc-2", fullName: "Dr Ravi Shah", presence: "NOT_IN_YET", booked: 2 }),
    ]);
    renderWithApp(<DoctorsTodayList date="2026-12-16" />);
    const meera = (await screen.findByText("Dr Meera Iyer")).closest("li")!;
    expect(within(meera).getByText("In")).toBeInTheDocument();
    expect(within(meera).getByText("4 booked, 1 walk-in")).toBeInTheDocument();
    const ravi = screen.getByText("Dr Ravi Shah").closest("li")!;
    expect(within(ravi).getByText("Not in yet")).toBeInTheDocument();
    expect(within(ravi).getByText("2 booked")).toBeInTheDocument();
    expect(appointmentsApi.listDoctors).toHaveBeenCalledWith("2026-12-16", undefined);
  });
});
