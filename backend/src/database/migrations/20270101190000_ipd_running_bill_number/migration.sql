-- An inpatient stay's running bill is numbered at admission, so a draft bill may now carry a
-- number when its source is IPD. Every other draft is still numbered only when finalised.
ALTER TABLE "billing"."billing_bill" DROP CONSTRAINT "billing_bill_number_check";
ALTER TABLE "billing"."billing_bill" ADD CONSTRAINT "billing_bill_number_check" CHECK ("status" <> 'DRAFT' OR "bill_number" IS NULL OR "source" = 'IPD');
