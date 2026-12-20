import type { Metadata } from "next";
import { MyAccountPage } from "@/features/auth";
import { MyStaffProfile } from "@/features/staff";

export const metadata: Metadata = { title: "My account" };

// The account (auth) with the person's own staff record (staff), which shows what fits their role.
export default function Page() {
  return <MyAccountPage staffProfile={<MyStaffProfile />} />;
}
