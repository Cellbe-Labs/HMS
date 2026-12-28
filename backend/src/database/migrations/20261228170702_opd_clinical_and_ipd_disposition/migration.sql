-- CreateEnum
CREATE TYPE "ipd"."ipd_discharge_disposition" AS ENUM ('NORMAL', 'LAMA', 'REFERRED_OUT', 'DECEASED');

-- AlterTable
ALTER TABLE "ipd"."ipd_admission" ADD COLUMN     "discharge_disposition" "ipd"."ipd_discharge_disposition",
ADD COLUMN     "disposition_note" TEXT,
ADD COLUMN     "referral_to" VARCHAR(255);

-- AlterTable
ALTER TABLE "opd"."opd_visit" ADD COLUMN     "icd10_code" VARCHAR(16),
ADD COLUMN     "icd10_description" VARCHAR(255),
ADD COLUMN     "referral_note" TEXT,
ADD COLUMN     "referred_to_department_id" UUID,
ADD COLUMN     "referred_to_doctor_id" UUID;

-- CreateTable
CREATE TABLE "opd"."opd_prescription_template" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "diagnosis" VARCHAR(500),
    "icd10_code" VARCHAR(16),
    "advice" TEXT,
    "medicines" JSONB NOT NULL DEFAULT '[]',
    "is_shared" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "opd_prescription_template_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "opd_prescription_template_branch_id_is_shared_idx" ON "opd"."opd_prescription_template"("branch_id", "is_shared");

-- CreateIndex
CREATE UNIQUE INDEX "opd_prescription_template_branch_id_name_key" ON "opd"."opd_prescription_template"("branch_id", "name");

