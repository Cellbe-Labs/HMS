import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/api-client";
import { renderWithApp } from "@/shared/test/render";
import { authApi } from "../api/auth-api";
import { LoginForm } from "./login-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

describe("LoginForm", () => {
  it("shows a specific title and recovery message when the account is locked", async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, "login").mockRejectedValueOnce(
      new ApiError(401, {
        code: "ACCOUNT_LOCKED",
        message: "Too many failed attempts. Try again in 11 min or ask an admin to unlock or reset your password.",
        details: { retryAfterMinutes: 11 },
      }),
    );

    renderWithApp(<LoginForm />);
    await user.type(screen.getByLabelText("Work email"), "ankit.soni@sanjeevanihospital.in");
    await user.type(screen.getByLabelText("Password"), "WrongPass1");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Account locked");
    expect(alert).toHaveTextContent("Try again in 11 min or ask an admin to unlock or reset your password.");
  });

  it("shows distinct error titles for expired temporary passwords, deactivated accounts and invalid credentials", async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, "login")
      .mockRejectedValueOnce(
        new ApiError(401, {
          code: "TEMPORARY_PASSWORD_EXPIRED",
          message: "Your temporary password expired after 72 hours. Ask an admin to reset your password.",
          details: null,
        }),
      )
      .mockRejectedValueOnce(
        new ApiError(401, {
          code: "ACCOUNT_DISABLED",
          message: "This account is deactivated. Ask an admin to reactivate it.",
          details: null,
        }),
      )
      .mockRejectedValueOnce(
        new ApiError(401, {
          code: "INVALID_CREDENTIALS",
          message: "Email or password is incorrect.",
          details: null,
        }),
      );

    renderWithApp(<LoginForm />);
    await user.type(screen.getByLabelText("Work email"), "ankit.soni@sanjeevanihospital.in");
    await user.type(screen.getByLabelText("Password"), "WrongPass1");

    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Temporary password expired");

    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Account deactivated");

    await user.click(screen.getByRole("button", { name: "Log in" }));
    const invalidAlert = await screen.findByRole("alert");
    expect(invalidAlert).toHaveTextContent("Email or password is incorrect");
  });

  it("toggles password visibility with the eye button", async () => {
    const user = userEvent.setup();
    renderWithApp(<LoginForm />);

    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(input).toHaveAttribute("type", "password");
  });
});
