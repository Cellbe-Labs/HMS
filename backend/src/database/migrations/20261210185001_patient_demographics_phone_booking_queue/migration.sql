-- CreateEnum
CREATE TYPE "patients"."patients_marital_status" AS ENUM ('SINGLE', 'MARRIED', 'WIDOWED', 'DIVORCED', 'SEPARATED');

-- AlterTable
ALTER TABLE "appointments"."appointments_appointment" ADD COLUMN     "guest_name" TEXT,
ADD COLUMN     "guest_phone" TEXT,
ADD COLUMN     "queue_rank" INTEGER,
ALTER COLUMN "patient_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "patients"."patients_patient" ADD COLUMN     "emergency2_name" TEXT,
ADD COLUMN     "emergency2_phone" TEXT,
ADD COLUMN     "emergency2_relation" TEXT,
ADD COLUMN     "guardian_name" TEXT,
ADD COLUMN     "guardian_phone" TEXT,
ADD COLUMN     "guardian_relation" TEXT,
ADD COLUMN     "marital_status" "patients"."patients_marital_status",
ADD COLUMN     "nationality" TEXT,
ADD COLUMN     "occupation" TEXT,
ADD COLUMN     "preferred_language" TEXT,
ADD COLUMN     "referred_by" TEXT,
ADD COLUMN     "staff_note" TEXT;
