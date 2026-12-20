-- AlterTable
ALTER TABLE "housekeeping"."housekeeping_request" ADD COLUMN     "bed_free_note" TEXT;

-- AlterTable
ALTER TABLE "radiology"."radiology_report" ADD COLUMN     "critical" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ot"."ot_surgery_set" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "surgery_id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "set_code" TEXT NOT NULL,
    "set_name" TEXT NOT NULL,
    "cycle_id" UUID,
    "sterile_until" TIMESTAMPTZ(3),
    "issued_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "ot_surgery_set_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ot_surgery_set_surgery_id_idx" ON "ot"."ot_surgery_set"("surgery_id");

-- CreateIndex
CREATE INDEX "ot_surgery_set_set_id_issued_at_idx" ON "ot"."ot_surgery_set"("set_id", "issued_at");

-- CreateIndex
CREATE INDEX "ot_surgery_set_cycle_id_idx" ON "ot"."ot_surgery_set"("cycle_id");

-- AddForeignKey
ALTER TABLE "ot"."ot_surgery_set" ADD CONSTRAINT "ot_surgery_set_surgery_id_fkey" FOREIGN KEY ("surgery_id") REFERENCES "ot"."ot_surgery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
