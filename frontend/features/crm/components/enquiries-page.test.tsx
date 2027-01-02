import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { crmApi } from "../api/crm-api";
import { lead } from "../test-fixtures";
import { LeadsPage } from "./leads-page";

vi.mock("@/features/settings", () => ({ DepartmentPicker: () => null }));

const page = <T,>(data: T[]) => ({ data, meta: { page: 1, pageSize: 25, total: data.length } });

describe("Enquiries page", () => {
  it("lists enquiries with Register and book carrying the caller's name and phone", async () => {
    vi.spyOn(crmApi, "assignees").mockResolvedValue([]);
    vi.spyOn(crmApi, "listTasks").mockResolvedValue(page([]));
    vi.spyOn(crmApi, "listLeads").mockResolvedValue(page([lead()]));
    renderWithApp(<LeadsPage />, { permissions: ["crm.enquiries.manage"] });
    const link = await screen.findByRole("link", { name: "Register and book" });
    expect(link.getAttribute("href")).toBe("/patients/new?name=Ravi+Kumar&phone=9876543210");
    expect(screen.getByRole("heading", { name: "Enquiries" })).toBeInTheDocument();
  });

  it("says what to do when there are no calls yet, and has a Due today tab for call-backs", async () => {
    vi.spyOn(crmApi, "assignees").mockResolvedValue([]);
    vi.spyOn(crmApi, "listLeads").mockResolvedValue(page([]));
    vi.spyOn(crmApi, "listTasks").mockResolvedValue(page([]));
    renderWithApp(<LeadsPage />, { permissions: ["crm.enquiries.manage"] });
    expect(await screen.findByText("No calls yet. Press Log enquiry when someone phones.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Due today/ }));
    expect(await screen.findByRole("table", { name: "Call-backs" })).toBeInTheDocument();
  });
});
