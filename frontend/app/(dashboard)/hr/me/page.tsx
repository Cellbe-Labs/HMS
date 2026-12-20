import type { Metadata } from "next";
import { MyAttendanceCard, MyAttendanceHeader, MyCorrectionsCard, MyLeaveCard } from "@/features/hr";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "My attendance" };

export default function Page() {
  return (
    <RequirePermission permission="hr.attendance.self">
      <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6">
        <MyAttendanceHeader />
        <MyAttendanceCard />
        <RequirePermission permission="hr.leave.apply" fallback={null}>
          <MyLeaveCard />
        </RequirePermission>
        <MyCorrectionsCard />
      </div>
    </RequirePermission>
  );
}
