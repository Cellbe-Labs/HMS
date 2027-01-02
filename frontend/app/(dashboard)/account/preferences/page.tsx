import type { Metadata } from "next";
import { MyPreferencesPage } from "@/features/auth";

export const metadata: Metadata = { title: "My preferences" };

export default function Page() {
  return <MyPreferencesPage />;
}
