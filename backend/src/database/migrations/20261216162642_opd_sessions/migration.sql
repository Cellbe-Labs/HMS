-- CreateEnum
CREATE TYPE "appointments"."appointments_opd_session_status" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'PAUSED', 'ENDED');

-- CreateEnum
CREATE TYPE "beds"."beds_reservation_status" AS ENUM ('HELD', 'USED', 'RELEASED', 'EXPIRED');

-- CreateTable
CREATE TABLE "appointments"."appointments_opd_session" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "appointments"."appointments_opd_session_status" NOT NULL DEFAULT 'NOT_STARTED',
    "started_at" TIMESTAMPTZ(3),
    "paused_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "delay_minutes" INTEGER,
    "delay_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "appointments_opd_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beds"."beds_reservation" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "bed_id" UUID,
    "bed_type" "beds"."beds_bed_type" NOT NULL,
    "planned_date" DATE NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "beds"."beds_reservation_status" NOT NULL DEFAULT 'HELD',
    "admission_id" UUID,
    "closed_at" TIMESTAMPTZ(3),
    "release_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "beds_reservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appointments_opd_session_branch_id_doctor_id_date_key" ON "appointments"."appointments_opd_session"("branch_id", "doctor_id", "date");

-- CreateIndex
CREATE INDEX "beds_reservation_branch_id_status_expires_at_idx" ON "beds"."beds_reservation"("branch_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "beds_reservation_branch_id_patient_id_status_idx" ON "beds"."beds_reservation"("branch_id", "patient_id", "status");

-- CreateIndex
CREATE INDEX "beds_reservation_branch_id_bed_id_status_idx" ON "beds"."beds_reservation"("branch_id", "bed_id", "status");

-- AddForeignKey
ALTER TABLE "beds"."beds_reservation" ADD CONSTRAINT "beds_reservation_bed_id_fkey" FOREIGN KEY ("bed_id") REFERENCES "beds"."beds_bed"("id") ON DELETE SET NULL ON UPDATE CASCADE;
