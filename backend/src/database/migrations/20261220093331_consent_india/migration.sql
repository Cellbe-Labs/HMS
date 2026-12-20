-- CreateEnum
CREATE TYPE "patients"."patients_consent_signed_with" AS ENUM ('SIGNATURE', 'THUMB_IMPRESSION');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "patients"."patients_consent_type" ADD VALUE 'ICU_ADMISSION';
ALTER TYPE "patients"."patients_consent_type" ADD VALUE 'LAMA';
ALTER TYPE "patients"."patients_consent_type" ADD VALUE 'REFUSAL_OF_TREATMENT';
ALTER TYPE "patients"."patients_consent_type" ADD VALUE 'MTP';
ALTER TYPE "patients"."patients_consent_type" ADD VALUE 'PCPNDT';
ALTER TYPE "patients"."patients_consent_type" ADD VALUE 'RESEARCH';

-- AlterTable
ALTER TABLE "patients"."patients_consent" ADD COLUMN     "alternatives" TEXT,
ADD COLUMN     "benefits" TEXT,
ADD COLUMN     "doctor_name" TEXT,
ADD COLUMN     "doctor_registration_number" TEXT,
ADD COLUMN     "guardian_id_last4" TEXT,
ADD COLUMN     "guardian_id_number_encrypted" TEXT,
ADD COLUMN     "guardian_id_type" "patients"."patients_id_proof_type",
ADD COLUMN     "interpreter_name" TEXT,
ADD COLUMN     "nature" TEXT,
ADD COLUMN     "place" TEXT,
ADD COLUMN     "risks" TEXT,
ADD COLUMN     "signed_with" "patients"."patients_consent_signed_with" NOT NULL DEFAULT 'SIGNATURE',
ADD COLUMN     "witness_relation" TEXT;
