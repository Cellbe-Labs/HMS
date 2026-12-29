"use client";

import { useSyncExternalStore } from "react";
import { DoctorsTodayList } from "@/features/appointments";
import { PageHeader } from "@/shared/components/page-header";
import { useSessionInfo } from "@/shared/lib/session-context";
import { formatDay, todayIn } from "@/shared/lib/format";

const noSubscribe = () => () => {};

// Which doctors are in right now, their OPD hours and how many are booked. The desk opens this
// when it needs to answer "is Dr X here?"; it is not repeated on the queue or the desk home.
export function DoctorsAvailablePage() {
  const { hospital } = useSessionInfo();
  const today = useSyncExternalStore(noSubscribe, () => todayIn(hospital.timezone), () => "");
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Doctors available" description={today ? `${formatDay(today)}. Refreshes every 30 seconds.` : undefined} />
      {today && <DoctorsTodayList date={today} />}
    </div>
  );
}
