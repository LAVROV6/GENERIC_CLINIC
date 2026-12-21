-- AlterEnum: medical and patient-form document categories
ALTER TYPE "DocumentCategory" ADD VALUE 'PATIENT_FORM' BEFORE 'OTHER';
ALTER TYPE "DocumentCategory" ADD VALUE 'MEDICAL_REPORT' BEFORE 'OTHER';
ALTER TYPE "DocumentCategory" ADD VALUE 'LAB_RESULT' BEFORE 'OTHER';

-- CreateEnum
CREATE TYPE "ScanKind" AS ENUM ('PATIENT_FORM', 'PASSPORT', 'MEDICAL');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PROCESSING', 'READY', 'FAILED', 'APPLIED', 'DISCARDED');

-- CreateTable
CREATE TABLE "client_passports" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "document_type" TEXT,
    "passport_number_encrypted" TEXT NOT NULL,
    "issuing_country_id" UUID,
    "nationality_id" UUID,
    "surname" TEXT,
    "given_names" TEXT,
    "sex" CHAR(1),
    "date_of_birth" DATE,
    "place_of_birth" TEXT,
    "issue_date" DATE,
    "expiry_date" DATE,
    "issuing_authority" TEXT,
    "mrz_verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "source_document_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_passports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_scans" (
    "id" UUID NOT NULL,
    "kind" "ScanKind" NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'PROCESSING',
    "client_id" UUID,
    "document_id" UUID,
    "original_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "is_confidential" BOOLEAN NOT NULL DEFAULT false,
    "engine" TEXT,
    "result_encrypted" TEXT,
    "error" TEXT,
    "created_by_id" UUID,
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_scans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "client_passports_client_id_key" ON "client_passports"("client_id");

-- CreateIndex
CREATE INDEX "client_passports_expiry_date_idx" ON "client_passports"("expiry_date");

-- CreateIndex
CREATE INDEX "document_scans_status_created_at_idx" ON "document_scans"("status", "created_at");

-- CreateIndex
CREATE INDEX "document_scans_client_id_idx" ON "document_scans"("client_id");

-- AddForeignKey
ALTER TABLE "client_passports" ADD CONSTRAINT "client_passports_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_passports" ADD CONSTRAINT "client_passports_issuing_country_id_fkey" FOREIGN KEY ("issuing_country_id") REFERENCES "countries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_passports" ADD CONSTRAINT "client_passports_nationality_id_fkey" FOREIGN KEY ("nationality_id") REFERENCES "countries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_passports" ADD CONSTRAINT "client_passports_source_document_id_fkey" FOREIGN KEY ("source_document_id") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_passports" ADD CONSTRAINT "client_passports_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_scans" ADD CONSTRAINT "document_scans_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_scans" ADD CONSTRAINT "document_scans_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_scans" ADD CONSTRAINT "document_scans_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
