import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { BackButton } from "./back-button";

const back = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ back, push }), usePathname: () => "/x" }));

describe("BackButton", () => {
  it("shows only the arrow, named Back for screen readers and on hover", () => {
    renderWithApp(<BackButton />);
    const button = screen.getByRole("button", { name: "Back" });
    expect(button).toHaveAttribute("title", "Back");
    expect(button).not.toHaveTextContent("Back");
  });

  it("goes to the fallback when the tab has no history", async () => {
    vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    renderWithApp(<BackButton fallback="/dashboard" />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Back" }));
    expect(push).toHaveBeenCalledWith("/dashboard");
  });
});
