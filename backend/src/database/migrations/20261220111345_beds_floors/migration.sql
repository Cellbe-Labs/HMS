-- AlterTable
ALTER TABLE "beds"."beds_ward" ADD COLUMN     "floor_id" UUID;

-- CreateTable
CREATE TABLE "beds"."beds_floor" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "beds_floor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "beds_floor_branch_id_is_active_sort_order_idx" ON "beds"."beds_floor"("branch_id", "is_active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "beds_floor_branch_id_name_key" ON "beds"."beds_floor"("branch_id", "name");

-- CreateIndex
CREATE INDEX "beds_ward_floor_id_idx" ON "beds"."beds_ward"("floor_id");

-- AddForeignKey
ALTER TABLE "beds"."beds_ward" ADD CONSTRAINT "beds_ward_floor_id_fkey" FOREIGN KEY ("floor_id") REFERENCES "beds"."beds_floor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
