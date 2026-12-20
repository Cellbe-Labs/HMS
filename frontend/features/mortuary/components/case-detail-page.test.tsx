import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { mortuaryApi } from "../api/mortuary-api";
import { mortuaryCase } from "../test-fixtures";
import { MortuaryCaseDetailPage } from "./case-detail-page";

function setup(permissions: string[]) {
  vi.spyOn(mortuaryApi, "getCase").mockResolvedValue(mortuaryCase({ isMlc: true, emergencyCaseId: "er-1" }));
  renderWithApp(<MortuaryCaseDetailPage caseId="case-1" />, { permissions });
}

describe("MortuaryCaseDetailPage", () => {
  it("links to the emergency case for a role that can open it", async () => {
    setup(["mortuary.read", "emergency.read"]);
    expect(await screen.findByRole("link", { name: "Open the emergency case" })).toHaveAttribute("href", "/emergency/er-1");
  });

  it("names the emergency case without a link otherwise", async () => {
    setup(["mortuary.read"]);
    expect(await screen.findByText("Linked to an emergency case")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open the emergency case" })).not.toBeInTheDocument();
  });
});
