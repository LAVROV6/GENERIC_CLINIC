-- CreateEnum
CREATE TYPE "TreatmentPathway" AS ENUM ('COORDINATED', 'IMMERSIVE');

-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "treatment_pathway" "TreatmentPathway";
