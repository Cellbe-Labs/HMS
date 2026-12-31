-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_batch_status" AS ENUM ('ACTIVE', 'QUARANTINED', 'RECALLED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_store_kind" AS ENUM ('MAIN', 'OPD_COUNTER', 'IPD_STORE', 'OTHER');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_recall_source" AS ENUM ('MANUFACTURER', 'REGULATOR', 'INTERNAL');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_stock_count_status" AS ENUM ('DRAFT', 'COUNTING', 'SUBMITTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_transfer_status" AS ENUM ('REQUESTED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_payment_mode" AS ENUM ('CASH', 'UPI', 'CARD', 'CHEQUE');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_purchase_status" AS ENUM ('ACTIVE', 'REVERSED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_purchase_order_status" AS ENUM ('DRAFT', 'APPROVED', 'SENT', 'PARTLY_RECEIVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_supplier_payment_mode" AS ENUM ('CASH', 'BANK', 'UPI', 'CHEQUE');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_interaction_severity" AS ENUM ('MINOR', 'MODERATE', 'MAJOR', 'CONTRAINDICATED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_pending_item_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_storage_condition" AS ENUM ('ROOM', 'COLD_CHAIN_2_8C', 'FREEZER', 'PROTECT_FROM_LIGHT');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_price_source" AS ENUM ('MEDICINE_PRICE', 'BATCH_MRP');

-- CreateEnum
CREATE TYPE "pharmacy"."pharmacy_price_list_kind" AS ENUM ('GENERAL', 'STAFF', 'INSURANCE', 'CORPORATE');

-- AlterEnum
ALTER TYPE "accounts"."accounts_voucher_source" ADD VALUE 'DOCUMENT';

-- AlterEnum
ALTER TYPE "pharmacy"."pharmacy_movement_type" ADD VALUE 'TRANSFER';

-- AlterTable
ALTER TABLE "inventory"."inventory_supplier" ADD COLUMN     "drug_licence_number" TEXT;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_batch" ADD COLUMN     "markdown_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "status" "pharmacy"."pharmacy_batch_status" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "status_reason" TEXT,
ADD COLUMN     "store_id" UUID;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_medicine" ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "brand_name" TEXT,
ADD COLUMN     "composition" TEXT,
ADD COLUMN     "drug_class" TEXT,
ADD COLUMN     "in_formulary" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lead_time_days" INTEGER,
ADD COLUMN     "manufacturer" TEXT,
ADD COLUMN     "max_level" INTEGER,
ADD COLUMN     "pack_label" TEXT,
ADD COLUMN     "rack_location" TEXT,
ADD COLUMN     "storage_condition" "pharmacy"."pharmacy_storage_condition",
ADD COLUMN     "units_per_pack" INTEGER,
ADD COLUMN     "ved_class" TEXT;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_purchase" ADD COLUMN     "freight_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "invoice_total_minor" INTEGER,
ADD COLUMN     "purchase_order_id" UUID,
ADD COLUMN     "reverse_reason" TEXT,
ADD COLUMN     "reversed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reversed_by" UUID,
ADD COLUMN     "status" "pharmacy"."pharmacy_purchase_status" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tax_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_purchase_line" ADD COLUMN     "discount_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "free_quantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tax_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tax_percent" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_return" ADD COLUMN     "refund_mode" "pharmacy"."pharmacy_payment_mode";

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_sale" ADD COLUMN     "bill_discount_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "cancelled_by" UUID,
ADD COLUMN     "change_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "discount_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "discount_reason" TEXT,
ADD COLUMN     "pharmacist_name" TEXT,
ADD COLUMN     "pharmacist_registration_number" TEXT,
ADD COLUMN     "prescriber_name" TEXT,
ADD COLUMN     "prescriber_registration_number" TEXT,
ADD COLUMN     "price_list_id" UUID,
ADD COLUMN     "price_list_name" TEXT,
ADD COLUMN     "round_off_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tendered_minor" INTEGER,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_sale_line" ADD COLUMN     "batch_override_reason" TEXT,
ADD COLUMN     "bill_discount_share_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "discount_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "is_scheme" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "markdown_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mrp_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "price_source" TEXT NOT NULL DEFAULT 'MEDICINE_PRICE',
ADD COLUMN     "scheme_label" TEXT;

-- AlterTable
ALTER TABLE "pharmacy"."pharmacy_supplier_return" ADD COLUMN     "debit_note_number" TEXT,
ADD COLUMN     "purchase_id" UUID;

-- AlterTable
ALTER TABLE "settings"."settings_hospital" ADD COLUMN     "drug_licence_number" TEXT;

-- CreateTable
CREATE TABLE "accounts"."accounts_posting" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "ref_type" TEXT NOT NULL,
    "ref_id" UUID NOT NULL,
    "ref_number" TEXT NOT NULL,
    "voucher_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "accounts_posting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_store" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "pharmacy"."pharmacy_store_kind" NOT NULL DEFAULT 'OTHER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_recall" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "recall_number" TEXT NOT NULL,
    "batch_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "medicine_name" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "source" "pharmacy"."pharmacy_recall_source" NOT NULL,
    "reason" TEXT NOT NULL,
    "recall_date" DATE NOT NULL,
    "notice_text" TEXT,
    "supplier_name" TEXT,
    "quantity_at_recall" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_recall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_stock_count" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "count_number" TEXT NOT NULL,
    "store_id" UUID,
    "status" "pharmacy"."pharmacy_stock_count_status" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "submitted_by" UUID,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_stock_count_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_stock_count_line" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "count_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "medicine_name" TEXT NOT NULL,
    "medicine_code" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "system_quantity" INTEGER NOT NULL,
    "counted_quantity" INTEGER,
    "unit_cost_minor" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_stock_count_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_transfer" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "transfer_number" TEXT NOT NULL,
    "from_store_id" UUID,
    "to_store_id" UUID,
    "status" "pharmacy"."pharmacy_transfer_status" NOT NULL DEFAULT 'REQUESTED',
    "note" TEXT,
    "issued_at" TIMESTAMPTZ(3),
    "issued_by" UUID,
    "received_at" TIMESTAMPTZ(3),
    "received_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_transfer_line" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "medicine_name" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_transfer_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_near_expiry_rule" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_near_expiry_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_near_expiry_notice" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_near_expiry_notice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_sale_payment" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "mode" "pharmacy"."pharmacy_payment_mode" NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "reference" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "pharmacy_sale_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_held_sale" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "patient_id" UUID,
    "draft" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_held_sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_setting" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "max_discount_percent" INTEGER NOT NULL DEFAULT 10,
    "invoice_terms" TEXT,
    "price_source" "pharmacy"."pharmacy_price_source" NOT NULL DEFAULT 'MEDICINE_PRICE',
    "mrp_includes_gst" BOOLEAN NOT NULL DEFAULT true,
    "margin_floor_percent" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_setting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_purchase_order" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "status" "pharmacy"."pharmacy_purchase_order_status" NOT NULL DEFAULT 'DRAFT',
    "expected_date" DATE,
    "note" TEXT,
    "total_minor" INTEGER NOT NULL,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by" UUID,
    "sent_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_purchase_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_purchase_order_line" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "received_quantity" INTEGER NOT NULL DEFAULT 0,
    "expected_rate_minor" INTEGER NOT NULL,
    "line_total_minor" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_purchase_order_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_supplier_payment" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "payment_number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_id" UUID,
    "amount_minor" INTEGER NOT NULL,
    "mode" "pharmacy"."pharmacy_supplier_payment_mode" NOT NULL,
    "reference" TEXT,
    "paid_on" DATE NOT NULL,
    "note" TEXT,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_supplier_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_interaction" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "generic_a" TEXT NOT NULL,
    "generic_b" TEXT NOT NULL,
    "severity" "pharmacy"."pharmacy_interaction_severity" NOT NULL,
    "message" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_interaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_medicine_safety" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "max_daily_dose" INTEGER,
    "pregnancy_category" TEXT,
    "min_age_years" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_medicine_safety_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_counselling" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "how_to_take" TEXT,
    "food_advice" TEXT,
    "warnings" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "pharmacy_counselling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_external_prescription" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "patient_id" UUID,
    "patient_name" TEXT NOT NULL,
    "doctor_name" TEXT NOT NULL,
    "doctor_registration_number" TEXT NOT NULL,
    "clinic" TEXT,
    "prescribed_on" DATE NOT NULL,
    "notes" TEXT,
    "refills_allowed" INTEGER NOT NULL DEFAULT 0,
    "retain_until" DATE NOT NULL,
    "document_key" TEXT,
    "document_name" TEXT,
    "document_mime_type" TEXT,
    "document_size" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_external_prescription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_external_prescription_sale" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "external_prescription_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "pharmacy_external_prescription_sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_pending_item" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "prescription_item_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "medicine_id" UUID,
    "medicine_name" TEXT NOT NULL,
    "prescribed_quantity" INTEGER NOT NULL,
    "dispensed_quantity" INTEGER NOT NULL,
    "status" "pharmacy"."pharmacy_pending_item_status" NOT NULL DEFAULT 'OPEN',
    "closed_reason" TEXT,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_pending_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_rx_arrival" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "doctor_id" UUID NOT NULL,
    "medicine_count" INTEGER NOT NULL,
    "arrived_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispensed_at" TIMESTAMPTZ(3),

    CONSTRAINT "pharmacy_rx_arrival_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_price_change" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "field" TEXT NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pharmacy_price_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_price_list" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "pharmacy"."pharmacy_price_list_kind" NOT NULL DEFAULT 'GENERAL',
    "discount_percent" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_price_list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_price_list_item" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "price_minor" INTEGER,
    "discount_percent" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_price_list_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pharmacy"."pharmacy_scheme" (
    "id" UUID NOT NULL,
    "hospital_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "buy_qty" INTEGER NOT NULL,
    "free_qty" INTEGER NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "pharmacy_scheme_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accounts_posting_voucher_id_idx" ON "accounts"."accounts_posting"("voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_posting_branch_id_ref_type_ref_id_key" ON "accounts"."accounts_posting"("branch_id", "ref_type", "ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_store_branch_id_code_key" ON "pharmacy"."pharmacy_store"("branch_id", "code");

-- CreateIndex
CREATE INDEX "pharmacy_recall_batch_id_idx" ON "pharmacy"."pharmacy_recall"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_recall_branch_id_recall_number_key" ON "pharmacy"."pharmacy_recall"("branch_id", "recall_number");

-- CreateIndex
CREATE INDEX "pharmacy_stock_count_branch_id_status_created_at_idx" ON "pharmacy"."pharmacy_stock_count"("branch_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_stock_count_branch_id_count_number_key" ON "pharmacy"."pharmacy_stock_count"("branch_id", "count_number");

-- CreateIndex
CREATE INDEX "pharmacy_stock_count_line_count_id_idx" ON "pharmacy"."pharmacy_stock_count_line"("count_id");

-- CreateIndex
CREATE INDEX "pharmacy_transfer_branch_id_status_created_at_idx" ON "pharmacy"."pharmacy_transfer"("branch_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_transfer_branch_id_transfer_number_key" ON "pharmacy"."pharmacy_transfer"("branch_id", "transfer_number");

-- CreateIndex
CREATE INDEX "pharmacy_transfer_line_transfer_id_idx" ON "pharmacy"."pharmacy_transfer_line"("transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_near_expiry_rule_branch_id_category_key" ON "pharmacy"."pharmacy_near_expiry_rule"("branch_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_near_expiry_notice_batch_id_day_key" ON "pharmacy"."pharmacy_near_expiry_notice"("batch_id", "day");

-- CreateIndex
CREATE INDEX "pharmacy_sale_payment_sale_id_idx" ON "pharmacy"."pharmacy_sale_payment"("sale_id");

-- CreateIndex
CREATE INDEX "pharmacy_held_sale_branch_id_user_id_expires_at_idx" ON "pharmacy"."pharmacy_held_sale"("branch_id", "user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_setting_hospital_id_key" ON "pharmacy"."pharmacy_setting"("hospital_id");

-- CreateIndex
CREATE INDEX "pharmacy_purchase_order_branch_id_status_created_at_idx" ON "pharmacy"."pharmacy_purchase_order"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "pharmacy_purchase_order_supplier_id_idx" ON "pharmacy"."pharmacy_purchase_order"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_purchase_order_branch_id_order_number_key" ON "pharmacy"."pharmacy_purchase_order"("branch_id", "order_number");

-- CreateIndex
CREATE INDEX "pharmacy_purchase_order_line_order_id_idx" ON "pharmacy"."pharmacy_purchase_order_line"("order_id");

-- CreateIndex
CREATE INDEX "pharmacy_purchase_order_line_medicine_id_idx" ON "pharmacy"."pharmacy_purchase_order_line"("medicine_id");

-- CreateIndex
CREATE INDEX "pharmacy_supplier_payment_supplier_id_paid_on_idx" ON "pharmacy"."pharmacy_supplier_payment"("supplier_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_supplier_payment_branch_id_payment_number_key" ON "pharmacy"."pharmacy_supplier_payment"("branch_id", "payment_number");

-- CreateIndex
CREATE INDEX "pharmacy_interaction_branch_id_is_active_idx" ON "pharmacy"."pharmacy_interaction"("branch_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_interaction_branch_id_generic_a_generic_b_key" ON "pharmacy"."pharmacy_interaction"("branch_id", "generic_a", "generic_b");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_medicine_safety_medicine_id_key" ON "pharmacy"."pharmacy_medicine_safety"("medicine_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_counselling_sale_id_medicine_id_key" ON "pharmacy"."pharmacy_counselling"("sale_id", "medicine_id");

-- CreateIndex
CREATE INDEX "pharmacy_external_prescription_branch_id_prescribed_on_idx" ON "pharmacy"."pharmacy_external_prescription"("branch_id", "prescribed_on");

-- CreateIndex
CREATE INDEX "pharmacy_external_prescription_patient_id_idx" ON "pharmacy"."pharmacy_external_prescription"("patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_external_prescription_sale_sale_id_key" ON "pharmacy"."pharmacy_external_prescription_sale"("sale_id");

-- CreateIndex
CREATE INDEX "pharmacy_external_prescription_sale_external_prescription_i_idx" ON "pharmacy"."pharmacy_external_prescription_sale"("external_prescription_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_pending_item_prescription_item_id_key" ON "pharmacy"."pharmacy_pending_item"("prescription_item_id");

-- CreateIndex
CREATE INDEX "pharmacy_pending_item_branch_id_status_created_at_idx" ON "pharmacy"."pharmacy_pending_item"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "pharmacy_pending_item_visit_id_idx" ON "pharmacy"."pharmacy_pending_item"("visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_rx_arrival_visit_id_key" ON "pharmacy"."pharmacy_rx_arrival"("visit_id");

-- CreateIndex
CREATE INDEX "pharmacy_rx_arrival_branch_id_dispensed_at_idx" ON "pharmacy"."pharmacy_rx_arrival"("branch_id", "dispensed_at");

-- CreateIndex
CREATE INDEX "pharmacy_price_change_medicine_id_changed_at_idx" ON "pharmacy"."pharmacy_price_change"("medicine_id", "changed_at");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_price_list_branch_id_name_key" ON "pharmacy"."pharmacy_price_list"("branch_id", "name");

-- CreateIndex
CREATE INDEX "pharmacy_price_list_item_medicine_id_idx" ON "pharmacy"."pharmacy_price_list_item"("medicine_id");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_price_list_item_price_list_id_medicine_id_key" ON "pharmacy"."pharmacy_price_list_item"("price_list_id", "medicine_id");

-- CreateIndex
CREATE INDEX "pharmacy_scheme_branch_id_medicine_id_is_active_idx" ON "pharmacy"."pharmacy_scheme"("branch_id", "medicine_id", "is_active");

-- CreateIndex
CREATE INDEX "pharmacy_medicine_branch_id_barcode_idx" ON "pharmacy"."pharmacy_medicine"("branch_id", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "pharmacy_medicine_hospital_id_barcode_key" ON "pharmacy"."pharmacy_medicine"("hospital_id", "barcode");

-- AddForeignKey
ALTER TABLE "accounts"."accounts_posting" ADD CONSTRAINT "accounts_posting_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "accounts"."accounts_voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_stock_count_line" ADD CONSTRAINT "pharmacy_stock_count_line_count_id_fkey" FOREIGN KEY ("count_id") REFERENCES "pharmacy"."pharmacy_stock_count"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_transfer_line" ADD CONSTRAINT "pharmacy_transfer_line_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "pharmacy"."pharmacy_transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_sale_payment" ADD CONSTRAINT "pharmacy_sale_payment_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "pharmacy"."pharmacy_sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_purchase_order_line" ADD CONSTRAINT "pharmacy_purchase_order_line_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "pharmacy"."pharmacy_purchase_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_purchase_order_line" ADD CONSTRAINT "pharmacy_purchase_order_line_medicine_id_fkey" FOREIGN KEY ("medicine_id") REFERENCES "pharmacy"."pharmacy_medicine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_external_prescription_sale" ADD CONSTRAINT "pharmacy_external_prescription_sale_external_prescription__fkey" FOREIGN KEY ("external_prescription_id") REFERENCES "pharmacy"."pharmacy_external_prescription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy"."pharmacy_price_list_item" ADD CONSTRAINT "pharmacy_price_list_item_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "pharmacy"."pharmacy_price_list"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

