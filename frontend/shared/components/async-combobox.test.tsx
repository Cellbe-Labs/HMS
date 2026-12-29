import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { AsyncCombobox } from "./async-combobox";

describe("AsyncCombobox", () => {
  it("does not fetch until opened, then searches by what is typed", async () => {
    const seen: { search: string; enabled: boolean }[] = [];
    const useOptions = vi.fn((args: { search: string; enabled: boolean }) => {
      seen.push(args);
      return { options: args.enabled ? [{ value: "1", label: "Dr Rao" }] : [], isPending: false };
    });
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithApp(<AsyncCombobox id="p" aria-label="Doctor" value="" onChange={onChange} useOptions={useOptions} />);
    expect(seen.every((a) => !a.enabled)).toBe(true);
    await user.click(screen.getByRole("combobox"));
    await waitFor(() => expect(seen.some((a) => a.enabled)).toBe(true));
    await user.type(screen.getByRole("combobox"), "ra");
    await waitFor(() => expect(seen.some((a) => a.search === "ra")).toBe(true));
    await user.click(await screen.findByRole("option", { name: /Dr Rao/ }));
    expect(onChange).toHaveBeenCalledWith("1");
  });
});
