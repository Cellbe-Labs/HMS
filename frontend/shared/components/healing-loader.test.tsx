import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HealingLoader, LOADER_MESSAGES } from "./healing-loader";

describe("HealingLoader", () => {
  it("is a polite status that rotates friendly messages when large", () => {
    render(<HealingLoader size="lg" />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent(LOADER_MESSAGES[0]!);
  });

  it("says Loading by default", () => {
    render(<HealingLoader />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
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
