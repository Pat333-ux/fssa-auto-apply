-- CreateEnum
CREATE TYPE "ResidentIdentityStatus" AS ENUM ('ACTIVE', 'DISABLED', 'REVOKED');

-- CreateTable
CREATE TABLE "resident_identities" (
    "identity_id" TEXT NOT NULL,
    "resident_id" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "ResidentIdentityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "disabled_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "resident_identities_pkey" PRIMARY KEY ("identity_id")
);

-- CreateIndex
CREATE INDEX "resident_identities_resident_id_status_idx" ON "resident_identities"("resident_id", "status");

-- CreateIndex
CREATE INDEX "resident_identities_status_idx" ON "resident_identities"("status");

-- CreateIndex
CREATE UNIQUE INDEX "resident_identities_issuer_subject_key" ON "resident_identities"("issuer", "subject");
