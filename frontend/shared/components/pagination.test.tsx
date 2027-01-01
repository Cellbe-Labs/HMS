import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Pagination } from "./pagination";

describe("Pagination", () => {
  it("hides Previous and Next on a single page but keeps the count", () => {
    render(<Pagination page={1} pageSize={25} total={3} onPageChange={() => {}} />);
    expect(screen.getByText("of")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Next/ })).not.toBeInTheDocument();
  });
  it("shows them with several pages", () => {
    render(<Pagination page={1} pageSize={25} total={60} onPageChange={() => {}} />);
    expect(screen.getByRole("button", { name: /Next/ })).toBeInTheDocument();
  });
});
