"use client";

import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { ApiError } from "@/shared/lib/api-client";
import { useUpdateStaff } from "../hooks/use-staff";
import type { StaffProfile } from "../types";

// Marking staff inactive also deactivates their login on the server, so they cannot keep using Hospital.
export function StaffStatusDialog({ staff, open, onClose }: { staff: StaffProfile; open: boolean; onClose: () => void }) {
  const update = useUpdateStaff(staff.id);
  const loginActive = !!staff.user?.isActive;
  const deactivating = staff.isActive;
  const error = update.error instanceof ApiError ? update.error : undefined;

  const confirm = () => {
    update.mutate({ isActive: !staff.isActive, version: staff.version }, { onSuccess: onClose });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={deactivating ? `Mark ${staff.fullName} inactive?` : `Mark ${staff.fullName} active?`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={deactivating ? "danger" : "primary"} disabled={update.isPending} onClick={confirm}>
            {deactivating ? "Mark inactive" : "Mark active"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert tone="critical" title="Not changed">{error.message}</Alert>}
        <p>
          {deactivating
            ? "They no longer appear in staff lists for new work. Their records are kept."
            : "They appear in staff lists again. Their login, if any, is not reactivated automatically."}
        </p>
        {deactivating && loginActive && (
          <p className="text-ink-muted">Their login ({staff.user!.email}) is deactivated too, and they are logged out at once.</p>
        )}
      </div>
    </Dialog>
  );
}
