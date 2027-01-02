-- AlterTable
ALTER TABLE "auth"."auth_user" ADD COLUMN     "preferences" JSONB NOT NULL DEFAULT '{}';

