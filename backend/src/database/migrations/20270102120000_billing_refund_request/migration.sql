-- CreateEnum
CREATE TYPE "billing"."billing_refund_request_status" AS ENUM ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED');

-- CreateTable
CREATE TABLE "billing"."billing_refund_request" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "bill_id" UUID,
    "mode" "billing"."billing_payment_mode" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "status" "billing"."billing_refund_request_status" NOT NULL DEFAULT 'REQUESTED',
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ(3),
    "reject_reason" TEXT,
    "paid_by" UUID,
    "paid_at" TIMESTAMPTZ(3),
    "payment_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "billing_refund_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "billing_refund_request_branch_id_status_created_at_idx" ON "billing"."billing_refund_request"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "billing_refund_request_branch_id_patient_id_idx" ON "billing"."billing_refund_request"("branch_id", "patient_id");
