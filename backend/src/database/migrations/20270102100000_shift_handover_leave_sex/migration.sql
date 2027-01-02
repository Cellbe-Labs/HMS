-- CreateEnum
CREATE TYPE "hr"."hr_leave_eligible_sex" AS ENUM ('ANY', 'FEMALE', 'MALE');

-- CreateEnum
CREATE TYPE "staff"."staff_sex" AS ENUM ('FEMALE', 'MALE', 'OTHER');

-- AlterTable
ALTER TABLE "hr"."hr_leave_type" ADD COLUMN     "eligible_sex" "hr"."hr_leave_eligible_sex" NOT NULL DEFAULT 'ANY';

-- AlterTable
ALTER TABLE "staff"."staff_member" ADD COLUMN     "sex" "staff"."staff_sex";

-- CreateTable
CREATE TABLE "billing"."billing_shift_handover" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "shift_start" TIMESTAMPTZ(3) NOT NULL,
    "shift_end" TIMESTAMPTZ(3) NOT NULL,
    "totals_by_mode" JSONB NOT NULL,
    "net_minor" INTEGER NOT NULL,
    "opening_cash_minor" INTEGER NOT NULL,
    "expected_cash_minor" INTEGER NOT NULL,
    "counted_cash_minor" INTEGER NOT NULL,
    "difference_minor" INTEGER NOT NULL,
    "signed_off_by" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "billing_shift_handover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "billing_shift_handover_branch_id_shift_end_idx" ON "billing"."billing_shift_handover"("branch_id", "shift_end");

-- CreateIndex
CREATE INDEX "billing_shift_handover_branch_id_user_id_shift_end_idx" ON "billing"."billing_shift_handover"("branch_id", "user_id", "shift_end");

