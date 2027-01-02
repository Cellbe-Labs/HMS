import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { DepartmentDirectoryPage } from "./department-directory-page";

// The directory reads settings through its public hook (another feature's api file is internal).
const useDepartments = vi.hoisted(() => vi.fn());
vi.mock("@/features/settings", () => ({ useDepartments }));

const dept = (over: Record<string, unknown>) => ({
  id: "d1",
  code: "CARD",
  name: "Cardiology",
  kind: "CLINICAL",
  floor: "2nd floor",
  wing: "East wing",
  opdTimings: "Mon-Sat 09:00-17:00",
  phone: "9876543210",
  isActive: true,
  version: 1,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...over,
});

const result = (over: Record<string, unknown> = {}) => ({
  isPending: false,
  isPlaceholderData: false,
  error: null,
  refetch: vi.fn(),
  data: {
    data: [dept({}), dept({ id: "d2", code: "RAD", name: "Radiology", kind: "DIAGNOSTIC", floor: null, wing: null, opdTimings: null, phone: null })],
    meta: { page: 1, pageSize: 25, total: 2, totalPages: 1 },
  },
  ...over,
});

describe("DepartmentDirectoryPage", () => {
  beforeEach(() => useDepartments.mockReset());

  it("shows where each department is, its timings and a desk phone to call", () => {
    useDepartments.mockReturnValue(result());
    renderWithApp(<DepartmentDirectoryPage />, { permissions: ["settings.read"] });

    expect(screen.getByRole("heading", { name: "Department directory" })).toBeInTheDocument();
    const cardiology = screen.getByText("Cardiology").closest("tr")!;
    expect(cardiology).toHaveTextContent("CARD · Clinical");
    expect(cardiology).toHaveTextContent("2nd floor, East wing");
    expect(cardiology).toHaveTextContent("Mon-Sat 09:00-17:00");
    expect(screen.getByRole("link", { name: /Call Cardiology desk/ })).toHaveAttribute("href", "tel:9876543210");
    // Missing details are left blank, not filled with dashes.
    const radiology = screen.getByText("Radiology").closest("tr")!;
    expect(radiology).not.toHaveTextContent("—");
    expect(radiology).not.toHaveTextContent("Not set");
    expect(screen.getByRole("columnheader", { name: "Who to call" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Call Radiology/ })).not.toBeInTheDocument();
    // Read-only, and only active departments, A to Z.
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(useDepartments).toHaveBeenCalledWith(expect.objectContaining({ isActive: true, sort: "name" }));
  });

  it("searches and filters by type on the API", async () => {
    const user = userEvent.setup();
    useDepartments.mockReturnValue(result());
    renderWithApp(<DepartmentDirectoryPage />, { permissions: ["settings.read"] });

    await user.selectOptions(screen.getByLabelText("Filter by type"), "DIAGNOSTIC");
    expect(useDepartments).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "DIAGNOSTIC", page: 1 }));
    await user.type(screen.getByLabelText("Search departments"), "rad");
    await waitFor(() => expect(useDepartments).toHaveBeenLastCalledWith(expect.objectContaining({ search: "rad", kind: "DIAGNOSTIC" })));
  });

  it("says when nothing matches", () => {
    useDepartments.mockReturnValue(result({ data: { data: [], meta: { page: 1, pageSize: 25, total: 0, totalPages: 0 } } }));
    renderWithApp(<DepartmentDirectoryPage />, { permissions: ["settings.read"] });
    expect(screen.getByText(/No departments yet/)).toBeInTheDocument();
  });

  it("shows the error with a way to try again", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    useDepartments.mockReturnValue(result({ data: undefined, error: new Error("Could not load departments"), refetch }));
    renderWithApp(<DepartmentDirectoryPage />, { permissions: ["settings.read"] });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load departments");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });
});
