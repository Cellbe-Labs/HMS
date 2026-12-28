"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { toast } from "@/shared/lib/toast";
import { useSetVideoLink } from "../hooks/use-appointments";
import { videoLinkSchema } from "../schemas/appointment-schemas";
import type { Appointment } from "../types";

export function VideoLinkDialog({
  appointment,
  open,
  onClose,
}: {
  appointment: Appointment;
  open: boolean;
  onClose: () => void;
}) {
  const setLink = useSetVideoLink();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.input<typeof videoLinkSchema>, unknown, z.output<typeof videoLinkSchema>>({
    resolver: zodResolver(videoLinkSchema),
    values: { videoLink: appointment.videoLink ?? "" },
  });

  const submit = handleSubmit(({ videoLink }) =>
    setLink.mutate(
      { id: appointment.id, videoLink, version: appointment.version },
      {
        onSuccess: () => {
          onClose();
          toast(
            videoLink
              ? `Video link saved for token ${appointment.tokenNumber}`
              : `Video link cleared for token ${appointment.tokenNumber}`,
          );
        },
      },
    ),
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        appointment.videoLink
          ? `Update video link for ${appointment.patient.fullName}`
          : `Set video link for ${appointment.patient.fullName}`
      }
      description="Paste the teleconsult meeting URL (leave blank to clear). Both staff and the doctor can open it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="appt-video-link-form" disabled={setLink.isPending}>
            {setLink.isPending ? "Saving…" : "Save link"}
          </Button>
        </>
      }
    >
      <form id="appt-video-link-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {setLink.error && (
          <Alert tone="critical" title="Link not saved">
            {setLink.error.message}
          </Alert>
        )}
        <Field
          label="Video link"
          htmlFor="appt-video-link"
          hint="Must start with https://"
          error={errors.videoLink?.message}
        >
          <Input
            id="appt-video-link"
            placeholder="https://meet.example.com/room-code"
            invalid={!!errors.videoLink}
            {...register("videoLink")}
          />
        </Field>
      </form>
    </Dialog>
  );
}
