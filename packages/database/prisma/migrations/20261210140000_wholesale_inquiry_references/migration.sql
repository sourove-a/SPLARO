-- Wholesale application references: pasted links + picked SPLARO products.
-- Idempotent: safe to re-run on envs that were synced with `db push`.
ALTER TABLE "WholesaleInquiry" ADD COLUMN IF NOT EXISTS "referenceLinks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "WholesaleInquiry" ADD COLUMN IF NOT EXISTS "productIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
