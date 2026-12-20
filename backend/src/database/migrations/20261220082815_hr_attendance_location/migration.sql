-- AlterTable
ALTER TABLE "hr"."hr_attendance" ADD COLUMN     "check_in_accuracy_meters" DOUBLE PRECISION,
ADD COLUMN     "check_in_distance_meters" INTEGER,
ADD COLUMN     "check_in_ip" TEXT,
ADD COLUMN     "check_in_latitude" DOUBLE PRECISION,
ADD COLUMN     "check_in_longitude" DOUBLE PRECISION,
ADD COLUMN     "check_in_user_agent" TEXT,
ADD COLUMN     "check_out_accuracy_meters" DOUBLE PRECISION,
ADD COLUMN     "check_out_distance_meters" INTEGER,
ADD COLUMN     "check_out_ip" TEXT,
ADD COLUMN     "check_out_latitude" DOUBLE PRECISION,
ADD COLUMN     "check_out_longitude" DOUBLE PRECISION,
ADD COLUMN     "check_out_user_agent" TEXT;

-- AlterTable
ALTER TABLE "settings"."settings_hospital" ADD COLUMN     "geofence_radius_meters" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;
