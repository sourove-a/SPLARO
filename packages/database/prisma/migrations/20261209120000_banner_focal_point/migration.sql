-- Hero banner focal point (0–1). Idempotent: environments drifted via db push.
ALTER TABLE "Banner"
  ADD COLUMN IF NOT EXISTS "focalX" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "focalY" DOUBLE PRECISION;
