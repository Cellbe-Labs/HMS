-- CreateEnum
CREATE TYPE "diet"."diet_pantry_category" AS ENUM ('FOOD', 'BEVERAGE', 'ATTENDANT_MEAL', 'TOILETRY', 'OTHER');

-- CreateEnum
CREATE TYPE "diet"."diet_pantry_order_status" AS ENUM ('PLACED', 'PREPARING', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "diet"."diet_pantry_order_for" AS ENUM ('PATIENT', 'ATTENDANT');

-- CreateEnum
CREATE TYPE "emergency"."emergency_outcome" AS ENUM ('SENT_HOME', 'LAMA', 'ABSCONDED', 'REFERRED', 'DIED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "settings"."settings_service_category" ADD VALUE 'DOCTOR_VISIT';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'SURGEON_FEE';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'ANAESTHESIA';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'OT';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'ICU';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'PHARMACY';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'INJECTION_IV';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'CONSUMABLE';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'IMPLANT';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'BLOOD';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'DIET';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'EQUIPMENT';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'PHYSIOTHERAPY';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'AMBULANCE';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'REGISTRATION';
ALTER TYPE "settings"."settings_service_category" ADD VALUE 'MISC';

-- AlterTable
ALTER TABLE "ambulance"."ambulance_trip" ADD COLUMN     "bill_id" UUID,
ADD COLUMN     "charge_note" TEXT;

-- AlterTable
ALTER TABLE "emergency"."emergency_case" ADD COLUMN     "died_at" TIMESTAMPTZ(3),
ADD COLUMN     "outcome" "emergency"."emergency_outcome";

-- AlterTable
ALTER TABLE "lab"."lab_order" ADD COLUMN     "charge_note" TEXT;

-- AlterTable
ALTER TABLE "staff"."staff_leave" ADD COLUMN     "hr_leave_id" UUID;

-- CreateTable
CREATE TABLE "diet"."diet_pantry_item" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "diet"."diet_pantry_category" NOT NULL,
    "price_minor" INTEGER NOT NULL,
    "tax_name" TEXT,
    "tax_rate_basis_points" INTEGER NOT NULL DEFAULT 0,
    "service_id" UUID,
    "bill_category" TEXT NOT NULL DEFAULT 'DIET',
    "hsn_sac" TEXT,
    "is_veg" BOOLEAN NOT NULL DEFAULT true,
    "diet_tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_available" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "diet_pantry_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet"."diet_pantry_order" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_number" TEXT,
    "admission_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "ward_name" TEXT NOT NULL,
    "bed_code" TEXT NOT NULL,
    "ordered_for" "diet"."diet_pantry_order_for" NOT NULL DEFAULT 'PATIENT',
    "notes" TEXT,
    "status" "diet"."diet_pantry_order_status" NOT NULL DEFAULT 'PLACED',
    "total_minor" INTEGER NOT NULL,
    "diet_override_reason" TEXT,
    "placed_by" UUID NOT NULL,
    "preparing_at" TIMESTAMPTZ(3),
    "preparing_by" UUID,
    "delivered_at" TIMESTAMPTZ(3),
    "delivered_by" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "bill_id" UUID,
    "charge_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "diet_pantry_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet"."diet_pantry_order_line" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "diet"."diet_pantry_category" NOT NULL,
    "bill_category" TEXT NOT NULL DEFAULT 'DIET',
    "hsn_sac" TEXT,
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,
    "tax_name" TEXT,
    "tax_rate_basis_points" INTEGER NOT NULL DEFAULT 0,
    "tax_minor" INTEGER NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "diet_pantry_order_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "diet_pantry_item_branch_id_is_available_idx" ON "diet"."diet_pantry_item"("branch_id", "is_available");

-- CreateIndex
CREATE UNIQUE INDEX "diet_pantry_item_branch_id_code_key" ON "diet"."diet_pantry_item"("branch_id", "code");

-- CreateIndex
CREATE INDEX "diet_pantry_order_branch_id_status_created_at_idx" ON "diet"."diet_pantry_order"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "diet_pantry_order_admission_id_created_at_idx" ON "diet"."diet_pantry_order"("admission_id", "created_at");

-- CreateIndex
CREATE INDEX "diet_pantry_order_patient_id_idx" ON "diet"."diet_pantry_order"("patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_pantry_order_branch_id_order_number_key" ON "diet"."diet_pantry_order"("branch_id", "order_number");

-- CreateIndex
CREATE INDEX "diet_pantry_order_line_order_id_idx" ON "diet"."diet_pantry_order_line"("order_id");

-- CreateIndex
CREATE INDEX "staff_leave_hr_leave_id_idx" ON "staff"."staff_leave"("hr_leave_id");

-- AddForeignKey
ALTER TABLE "diet"."diet_pantry_order_line" ADD CONSTRAINT "diet_pantry_order_line_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "diet"."diet_pantry_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
