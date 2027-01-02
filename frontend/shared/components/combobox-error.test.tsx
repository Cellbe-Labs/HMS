import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { Combobox } from "./combobox";

it("says the list could not load instead of saying nothing matches", async () => {
  renderWithApp(<Combobox id="doctor" aria-label="Doctor" value="" onChange={vi.fn()} options={[]} error="Server unavailable" emptyMessage="No doctor matches." />);
  await userEvent.setup().click(screen.getByRole("combobox", { name: "Doctor" }));
  expect(screen.getByText("Could not load the list: Server unavailable")).toBeInTheDocument();
  expect(screen.queryByText("No doctor matches.")).not.toBeInTheDocument();
});
