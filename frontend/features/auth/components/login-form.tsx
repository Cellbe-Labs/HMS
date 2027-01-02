"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Field, Input } from "@/shared/components/field";
import { ApiError } from "@/shared/lib/api-client";
import { applyApiErrors } from "@/shared/lib/forms";
import { useQueryClient } from "@tanstack/react-query";
import { NAVIGATION } from "@/shared/config/navigation";
import { authApi } from "../api/auth-api";
import { authKeys, useLogin } from "../hooks/use-auth";
import { loginSchema, type LoginValues } from "../schemas/auth-schemas";

const LOGIN_ERROR_TITLES: Record<string, string> = {
  INVALID_CREDENTIALS: "Email or password is incorrect",
  ACCOUNT_LOCKED: "Account locked",
  ACCOUNT_DISABLED: "Account deactivated",
  TEMPORARY_PASSWORD_EXPIRED: "Temporary password expired",
  TOO_MANY_REQUESTS: "Too many login attempts",
  DATABASE_UNAVAILABLE: "Database unavailable",
  SERVICE_UNAVAILABLE: "Server unavailable",
  VALIDATION_ERROR: "Check the form",
};

function loginErrorAlert(error: unknown): { title: string; message: string } | null {
  if (!error) return null;
  if (!(error instanceof ApiError)) {
    return { title: "Could not reach server", message: "Check your internet connection and try again." };
  }
  const title = LOGIN_ERROR_TITLES[error.code] ?? "Could not log in";
  const message =
    error.code === "INVALID_CREDENTIALS"
      ? `${error.message} Check your work email and password, or ask an admin to reset it.`
      : error.message;
  return { title, message };
}

// Only same-app paths, so a crafted link cannot send staff to another site after login.
function explicitNextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

// The saved start page counts only if it is a sidebar page this person has the permission for.
function openableStartPage(startPage: string | null, permissions: string[]) {
  if (!startPage) return null;
  const item = NAVIGATION.flatMap((g) => g.items).find((i) => i.href === startPage);
  return item && (!item.permission || permissions.includes(item.permission)) ? startPage : null;
}

const noSubscribe = () => () => {};

// Why the user landed here, read on the client only (the server render shows no message).
function loggedOutReason() {
  const reason = new URLSearchParams(window.location.search).get("reason");
  if (reason === "idle") return "You were logged out after a period of inactivity.";
  if (reason === "expired") return "Your session has ended. Log in again.";
  return null;
}

export function LoginForm() {
  const router = useRouter();
  const login = useLogin();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
  const reason = useSyncExternalStore(noSubscribe, loggedOutReason, () => null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  // TEST ONLY. On in local dev; in a deployed build it stays off unless NEXT_PUBLIC_TEST_AUTOFILL=true
  // is set for that deployment. A link like /login#email=a@b.c&password=... fills the form, for the
  // demo login sheet. The part after "#" is never sent to a server; it is removed from the address bar at once.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_TEST_AUTOFILL !== "true") return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const email = params.get("email");
    const password = params.get("password");
    if (!email && !password) return;
    if (email) setValue("email", email);
    if (password) setValue("password", password);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [setValue]);

  const onSubmit = handleSubmit((values) => {
    login.mutate(values, {
      onSuccess: async () => {
        const next = explicitNextPath();
        if (next) return router.replace(next);
        const me = await queryClient.fetchQuery({ queryKey: authKeys.me, queryFn: authApi.me, staleTime: 5 * 60_000 }).catch(() => null);
        router.replace((me && openableStartPage(me.preferences.startPage, me.permissions)) ?? "/dashboard");
      },
      onError: (err) => applyApiErrors(err, setError, ["email", "password"]),
    });
  });

  const errorAlert = loginErrorAlert(login.error);

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {reason && !errorAlert && <Alert tone="info" title={reason} />}
      {errorAlert && (
        <Alert tone="critical" title={errorAlert.title}>
          {errorAlert.message}
        </Alert>
      )}

      <Field label="Work email" htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="username" autoFocus invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message}>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            invalid={!!errors.password}
            className="pr-10"
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-muted hover:text-ink"
          >
            {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        </div>
      </Field>

      <Button type="submit" disabled={login.isPending} className="mt-2 w-full">
        {login.isPending ? "Logging in…" : "Log in"}
      </Button>
      <p className="text-caption text-ink-muted">Forgot your password? Ask your hospital admin to reset it.</p>
    </form>
  );
}
