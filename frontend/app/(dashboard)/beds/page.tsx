import type { Metadata } from "next";
import { RequirePermission } from "@/shared/components/require-permission";
import { BedBoardWithAdmit } from "./board-with-admit";

export const metadata: Metadata = { title: "Bed board" };

export default function Page() {
  return (
    <RequirePermission permission="beds.read">
      <BedBoardWithAdmit />
    </RequirePermission>
  );
}
