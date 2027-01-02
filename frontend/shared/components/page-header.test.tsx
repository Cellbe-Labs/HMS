import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { PageHeader } from "./page-header";

const back = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ back, push }), usePathname: () => "/x" }));

describe("PageHeader back", () => {
  beforeEach(() => {
    back.mockClear();
    push.mockClear();
  });

  it("returns to the previous page even when a fixed parent is given", async () => {
    vi.spyOn(window.history, "length", "get").mockReturnValue(4);
    renderWithApp(<PageHeader title="Tax invoice" backHref="/pharmacy/sales" />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(back).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("opens the parent page when the tab has no history", async () => {
    vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    renderWithApp(<PageHeader title="Tax invoice" backHref="/pharmacy/sales" />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(push).toHaveBeenCalledWith("/pharmacy/sales");
  });
});
