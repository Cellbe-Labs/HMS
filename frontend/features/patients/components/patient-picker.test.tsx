import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { patientsApi } from "../api/patients-api";
import { PatientPicker } from "./patient-picker";

const patient = (id: string, fullName: string) => ({ id, mrn: `MRN-${id}`, fullName, gender: "FEMALE", dateOfBirth: "1990-01-01", phone: "9876543210", category: "GENERAL", city: null });
const page = (...rows: ReturnType<typeof patient>[]) => ({ data: rows, meta: { page: 1, pageSize: 8, total: rows.length } }) as never;

describe("PatientPicker", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("lists the newest patients before anything is typed, and picks one", async () => {
    const search = vi.spyOn(patientsApi, "search").mockResolvedValue(page(patient("1", "Asha Rao")));
    const onPick = vi.fn();
    renderWithApp(<PatientPicker title="Whose record?" onPick={onPick} />, { permissions: ["patients.read"] });
    await userEvent.setup().click(screen.getByRole("searchbox"));
    expect(await screen.findByRole("list", { name: "Recently added patients" })).toBeInTheDocument();
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ sort: "-createdAt", search: undefined }));
    await userEvent.setup().click(screen.getByRole("button", { name: /Asha Rao/ }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }));
  });

  it("does not offer the recent patients as answers to a search still running", async () => {
    vi.spyOn(patientsApi, "search").mockImplementation((q) => (q.search ? new Promise(() => {}) : Promise.resolve(page(patient("1", "Asha Rao")))));
    renderWithApp(<PatientPicker title="Whose record?" onPick={vi.fn()} />, { permissions: ["patients.read"] });
    await userEvent.setup().click(screen.getByRole("searchbox"));
    await screen.findByRole("button", { name: /Asha Rao/ });
    await userEvent.setup().type(screen.getByRole("searchbox"), "Meena");
    expect(await screen.findByRole("list", { name: "Searching" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Asha Rao/ })).not.toBeInTheDocument();
  });

  it("says the search failed instead of saying nobody matches", async () => {
    vi.spyOn(patientsApi, "search").mockRejectedValue(new Error("Server unavailable"));
    renderWithApp(<PatientPicker title="Whose record?" onPick={vi.fn()} />, { permissions: ["patients.read"] });
    await userEvent.setup().click(screen.getByRole("searchbox"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load patients");
    expect(screen.queryByText(/No patient/)).not.toBeInTheDocument();
  });
});
