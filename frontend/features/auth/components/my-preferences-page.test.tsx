import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/shared/test/render";
import { authApi } from "../api/auth-api";
import type { MeResponse } from "../types";
import { MyPreferencesPage } from "./my-preferences-page";

const me: MeResponse = {
  user: { id: "u1", fullName: "Asha", email: "a@x.in", phone: null, lastLoginAt: null, passwordChangedAt: null, mustChangePassword: false, roles: [] },
  permissions: [],
  hospital: { name: "H", timezone: "Asia/Kolkata", currency: "INR", sessionIdleMinutes: 15 },
  preferences: { startPage: null, textSize: "normal", language: "en" },
};

describe("MyPreferencesPage", () => {
  it("says language is stored only and saves the choices", async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, "me").mockResolvedValue(me);
    const save = vi.spyOn(authApi, "savePreferences").mockImplementation(async (body) => body);
    renderWithApp(<MyPreferencesPage />);

    expect(await screen.findByText(/Screens are in English only for now/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Text size"), "large");
    await user.selectOptions(screen.getByLabelText("Language"), "hi");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));

    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toEqual({ startPage: null, textSize: "large", language: "hi" });
  });
});
