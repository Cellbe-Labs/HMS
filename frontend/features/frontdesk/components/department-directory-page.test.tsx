import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { DepartmentDirectoryPage } from "./department-directory-page";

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

describe("DepartmentDirectoryPage", () => {
  beforeEach(() => useDepartments.mockReset());

  it("shows where each department is, its timings and desk phone", () => {
    useDepartments.mockReturnValue({
      isPending: false,
      isPlaceholderData: false,
      error: null,
      data: {
        data: [dept({}), dept({ id: "d2", name: "Radiology", floor: null, wing: null, opdTimings: null, phone: null })],
        meta: { page: 1, pageSize: 25, total: 2, totalPages: 1 },
      },
    });
    renderWithApp(<DepartmentDirectoryPage />, { permissions: ["settings.read"] });

    expect(screen.getByRole("heading", { name: "Department directory" })).toBeInTheDocument();
    const cardiology = screen.getByText("Cardiology").closest("tr")!;
    expect(cardiology).toHaveTextContent("2nd floor, East wing");
    expect(cardiology).toHaveTextContent("Mon-Sat 09:00-17:00");
    expect(cardiology).toHaveTextContent("98765 43210");
    expect(screen.getByText("Radiology").closest("tr")).toHaveTextContent("Not set");
    // Read-only: no edit actions, and only active departments are asked for.
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(useDepartments).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }));
  });
});
