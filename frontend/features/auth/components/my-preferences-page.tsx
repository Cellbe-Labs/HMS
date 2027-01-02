"use client";

import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { Field, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PageSkeleton } from "@/shared/components/skeleton";
import { NAVIGATION } from "@/shared/config/navigation";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useMe, useSavePreferences } from "../hooks/use-auth";
import type { Language, Preferences, TextSize } from "../types";

const TEXT_SIZES: { value: TextSize; label: string }[] = [
  { value: "small", label: "Small" },
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
];

// Only the language choice is stored for now: screens are not translated yet, so picking Hindi
// changes nothing on screen until a translation layer exists.
const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi (हिन्दी)" },
];

// My preferences: start page, text size and language, saved per person and used on any device.
export function MyPreferencesPage() {
  const me = useMe();
  if (me.isError && !me.data) return <Alert tone="critical" title="Your preferences could not load">{me.error.message}</Alert>;
  if (!me.data) return <PageSkeleton />;
  return <PreferencesForm saved={me.data.preferences} />;
}

function PreferencesForm({ saved }: { saved: Preferences }) {
  const { permissions } = useSessionInfo();
  const save = useSavePreferences();
  const [values, setValues] = useState<Preferences>(saved);

  // The pages this person can open, as the sidebar shows them.
  const groups = NAVIGATION.map((group) => ({
    label: group.label ?? "Home",
    items: group.items.filter((item) => !item.permission || permissions.has(item.permission)),
  })).filter((group) => group.items.length > 0);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(values, { onSuccess: () => toast("Preferences saved") });
  };

  return (
    <>
      <PageHeader title="My preferences" description="These follow you to any computer you log in on." />
      <form onSubmit={submit} className="max-w-xl">
        <Card title="Display and start">
          <div className="flex flex-col gap-4">
            {save.isError && (
              <Alert tone="critical" title="Preferences not saved">
                {save.error.message}
              </Alert>
            )}
            <Field label="Start page" htmlFor="pref-start" hint="The page you land on after logging in.">
              <Select id="pref-start" value={values.startPage ?? "/dashboard"} onChange={(e) => setValues({ ...values, startPage: e.target.value === "/dashboard" ? null : e.target.value })}>
                {groups.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.items.map((item) => (
                      <option key={item.href} value={item.href}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label="Text size" htmlFor="pref-size" hint="Makes everything on screen smaller or larger.">
              <Select id="pref-size" value={values.textSize} onChange={(e) => setValues({ ...values, textSize: e.target.value as TextSize })}>
                {TEXT_SIZES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Language" htmlFor="pref-lang" hint="Your choice is saved. Screens are in English only for now.">
              <Select id="pref-lang" value={values.language} onChange={(e) => setValues({ ...values, language: e.target.value as Language })}>
                {LANGUAGES.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <Button type="submit" disabled={save.isPending}>
                Save preferences
              </Button>
            </div>
          </div>
        </Card>
      </form>
    </>
  );
}
