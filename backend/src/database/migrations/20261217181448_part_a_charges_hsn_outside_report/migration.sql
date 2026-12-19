-- CreateEnum
CREATE TYPE "ot"."ot_item_kind" AS ENUM ('CONSUMABLE', 'IMPLANT');

-- AlterTable
ALTER TABLE "bloodbank"."bloodbank_unit" ADD COLUMN     "bill_id" UUID,
ADD COLUMN     "charge_note" TEXT;

-- AlterTable
ALTER TABLE "lab"."lab_order_item" ADD COLUMN     "outside_report_file_name" TEXT,
ADD COLUMN     "outside_report_key" TEXT,
ADD COLUMN     "outside_report_mime_type" TEXT,
ADD COLUMN     "outside_report_size_bytes" INTEGER,
ADD COLUMN     "outside_report_uploaded_at" TIMESTAMPTZ(3),
ADD COLUMN     "outside_report_uploaded_by" UUID;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_medicine" ADD COLUMN     "hsn_code" TEXT;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_sale_line" ADD COLUMN     "hsn_code" TEXT;

-- AlterTable
ALTER TABLE "radiology"."radiology_order" ADD COLUMN     "charge_note" TEXT;

-- CreateTable
CREATE TABLE "ot"."ot_surgery_item" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "surgery_id" UUID NOT NULL,
    "kind" "ot"."ot_item_kind" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_minor" INTEGER,
    "tax_name" TEXT,
    "tax_rate_basis_points" INTEGER NOT NULL DEFAULT 0,
    "implant_serial" TEXT,
    "implant_batch" TEXT,
    "bill_id" UUID,
    "charged_at" TIMESTAMPTZ(3),
    "charge_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ot_surgery_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ot_surgery_item_surgery_id_idx" ON "ot"."ot_surgery_item"("surgery_id");

-- AddForeignKey
ALTER TABLE "ot"."ot_surgery_item" ADD CONSTRAINT "ot_surgery_item_surgery_id_fkey" FOREIGN KEY ("surgery_id") REFERENCES "ot"."ot_surgery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
