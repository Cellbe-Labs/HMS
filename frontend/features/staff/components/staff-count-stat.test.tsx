import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { staffApi } from "../api/staff-api";
import { StaffCountStat } from "./staff-count-stat";

const page = { data: [], meta: { page: 1, pageSize: 1, total: 85, totalPages: 85 } };

describe("StaffCountStat", () => {
  it("is not shown to a role that only looks staff up", () => {
    const list = vi.spyOn(staffApi, "list").mockResolvedValue(page);
    renderWithApp(<StaffCountStat />, { permissions: ["staff.read"] });
    expect(screen.queryByText("Active staff")).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it.each([["staff.manage"], ["reports.read"], ["mis.read"]])("shows the head count with %s", async (permission) => {
    vi.spyOn(staffApi, "list").mockResolvedValue(page);
    renderWithApp(<StaffCountStat />, { permissions: ["staff.read", permission] });
    expect(await screen.findByText("Active staff")).toBeInTheDocument();
  });
});
