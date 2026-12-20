import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_LOADER_LABEL, HealingLoader } from "./healing-loader";

describe("HealingLoader", () => {
  it("is a polite status with the default words", () => {
    render(<HealingLoader size="lg" />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent(DEFAULT_LOADER_LABEL);
  });

  it("shows the caller's own words", () => {
    render(<HealingLoader size="sm" label="Saving bill" />);
    expect(screen.getByRole("status")).toHaveTextContent("Saving bill");
  });

  it("hides the drawing from screen readers", () => {
    const { container } = render(<HealingLoader />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden");
  });
});
