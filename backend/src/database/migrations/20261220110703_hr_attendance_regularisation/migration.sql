-- CreateEnum
CREATE TYPE "hr"."hr_correction_kind" AS ENUM ('ON_DUTY', 'MISSED_PUNCH');

-- AlterEnum
ALTER TYPE "hr"."hr_attendance_source" ADD VALUE 'REGULARISED';

-- AlterTable
ALTER TABLE "hr"."hr_attendance" ADD COLUMN     "correction_id" UUID;

-- CreateTable
CREATE TABLE "hr"."hr_attendance_correction" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "work_date" DATE NOT NULL,
    "kind" "hr"."hr_correction_kind" NOT NULL,
    "check_in_at" TIMESTAMPTZ(3) NOT NULL,
    "check_out_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "hr"."hr_leave_status" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "attendance_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "hr_attendance_correction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hr_attendance_correction_branch_id_status_created_at_idx" ON "hr"."hr_attendance_correction"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "hr_attendance_correction_staff_id_work_date_idx" ON "hr"."hr_attendance_correction"("staff_id", "work_date");
