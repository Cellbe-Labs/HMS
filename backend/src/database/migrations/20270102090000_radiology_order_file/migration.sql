-- CreateTable
CREATE TABLE "radiology"."radiology_order_file" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "radiology_order_file_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "radiology_order_file_branch_id_order_id_idx" ON "radiology"."radiology_order_file"("branch_id", "order_id");

