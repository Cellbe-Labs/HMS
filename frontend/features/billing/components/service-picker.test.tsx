import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the test replaces the settings API the picker reads through
import { settingsApi } from "@/features/settings/api/settings-api";
import { renderWithApp } from "@/shared/test/render";
import { ServicePicker } from "./bill-editor";

const svc = (id: string, name: string, code: string) => ({ id, name, code, priceMinor: 50000, tax: null, isActive: true, category: "CONSULTATION" });
const page = (rows: ReturnType<typeof svc>[]) => ({ data: rows, meta: { page: 1, pageSize: 20, total: rows.length } });

describe("ServicePicker", () => {
  it("opens on click with services and their code and price", async () => {
    vi.spyOn(settingsApi, "listServices").mockResolvedValue(page([svc("s1", "Consultation", "CONS")]) as never);
    const user = userEvent.setup();
    renderWithApp(<ServicePicker onPick={vi.fn()} />, { permissions: ["billing.bills.create"] });
    await user.click(screen.getByRole("combobox", { name: /add a service/i }));
    expect(await screen.findByRole("option", { name: /Consultation/ })).toHaveTextContent(/CONS/);
  });

  it("does not keep listing unrelated services while a new search is loading", async () => {
    let finish: (v: unknown) => void = () => {};
    const list = vi.spyOn(settingsApi, "listServices");
    list.mockResolvedValueOnce(page([svc("s1", "X-ray chest", "XRAY")]) as never);
    const user = userEvent.setup();
    renderWithApp(<ServicePicker onPick={vi.fn()} />, { permissions: ["billing.bills.create"] });
    const box = screen.getByRole("combobox", { name: /add a service/i });
    await user.click(box);
    expect(await screen.findByRole("option", { name: /X-ray chest/ })).toBeInTheDocument();
    list.mockReturnValueOnce(new Promise((r) => (finish = r)) as never);
    await user.type(box, "consult");
    // The earlier search's rows are gone while the new search is pending.
    await vi.waitFor(() => expect(screen.queryByRole("option", { name: /X-ray chest/ })).not.toBeInTheDocument());
    finish(page([svc("s2", "Consultation", "CONS")]));
    expect(await screen.findByRole("option", { name: /Consultation/ })).toBeInTheDocument();
  });
});
