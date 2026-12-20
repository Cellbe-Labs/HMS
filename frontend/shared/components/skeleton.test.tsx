import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Skeleton, SkeletonList } from "./skeleton";

describe("Skeleton", () => {
  it("is hidden from screen readers and shimmers only when motion is allowed", () => {
    const { container } = render(<Skeleton className="h-4 w-10" />);
    const bar = container.querySelector("[data-skeleton]")!;
    expect(bar).toHaveAttribute("aria-hidden");
    const shine = bar.firstElementChild!;
    expect(shine.className).toContain("motion-safe:animate-[skeleton-shimmer");
    expect(shine.className).toContain("motion-reduce:hidden");
    // transform-only animation: no pulse on the bar itself
    expect(bar.className).not.toContain("animate-pulse");
  });

  it("SkeletonList announces its words as a status", () => {
    render(<SkeletonList rows={2} label="Loading sessions" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading sessions");
  });
});
