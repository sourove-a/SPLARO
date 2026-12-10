-- Wholesale B2B, Shopify-style: companies + locations + contacts, catalogs
-- (price lists, volume breaks, quantity rules), payment terms, draft orders,
-- and the B2B columns on Order. Purely additive.
--
-- Written idempotently like the rest of this directory: envs here drifted
-- through `db push`, so a migration that assumes a clean prior state exits 1
-- inside hostinger-build.sh and takes the whole deploy down with it.

-- ── Enums (pg has no CREATE TYPE IF NOT EXISTS) ──────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WholesalePaymentTerms') THEN
    CREATE TYPE "WholesalePaymentTerms" AS ENUM ('DUE_ON_RECEIPT', 'DUE_ON_FULFILLMENT', 'NET_7', 'NET_15', 'NET_30', 'NET_45', 'NET_60', 'NET_90');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WholesaleCompanyStatus') THEN
    CREATE TYPE "WholesaleCompanyStatus" AS ENUM ('ACTIVE', 'PAUSED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WholesaleContactRole') THEN
    CREATE TYPE "WholesaleContactRole" AS ENUM ('ADMIN', 'ORDERING');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WholesaleCatalogStatus') THEN
    CREATE TYPE "WholesaleCatalogStatus" AS ENUM ('ACTIVE', 'DRAFT', 'ARCHIVED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WholesaleDraftStatus') THEN
    CREATE TYPE "WholesaleDraftStatus" AS ENUM ('REQUESTED', 'OPEN', 'COMPLETED', 'CANCELLED');
  END IF;
END $$;

-- ── Columns on existing tables ────────────────────────────────────────────
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "companyId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "companyLocationId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentDueAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentTerms" "WholesalePaymentTerms";
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "purchaseOrderNumber" TEXT;
ALTER TABLE "WholesaleInquiry" ADD COLUMN IF NOT EXISTS "companyId" TEXT;

-- ── Tables ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "WholesaleCompany" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "externalId" TEXT,
    "note" TEXT,
    "status" "WholesaleCompanyStatus" NOT NULL DEFAULT 'ACTIVE',
    "paymentTerms" "WholesalePaymentTerms" NOT NULL DEFAULT 'DUE_ON_RECEIPT',
    "depositPercent" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WholesaleCompany_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WholesaleCompanyLocation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "recipient" TEXT,
    "addressLine" TEXT,
    "city" TEXT,
    "district" TEXT,
    "division" TEXT,
    "postalCode" TEXT,
    "country" TEXT NOT NULL DEFAULT 'Bangladesh',
    "taxId" TEXT,
    "taxExempt" BOOLEAN NOT NULL DEFAULT false,
    "paymentTerms" "WholesalePaymentTerms",
    "depositPercent" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WholesaleCompanyLocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WholesaleCompanyContact" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "locationId" TEXT,
    "role" "WholesaleContactRole" NOT NULL DEFAULT 'ORDERING',
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WholesaleCompanyContact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WholesaleCatalog" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "WholesaleCatalogStatus" NOT NULL DEFAULT 'DRAFT',
    "adjustmentPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "allProducts" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WholesaleCatalog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WholesaleCatalogLocation" (
    "catalogId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WholesaleCatalogLocation_pkey" PRIMARY KEY ("catalogId","locationId")
);

CREATE TABLE IF NOT EXISTS "WholesaleCatalogItem" (
    "id" TEXT NOT NULL,
    "catalogId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "fixedPrice" DECIMAL(10,2),
    "minQty" INTEGER NOT NULL DEFAULT 1,
    "maxQty" INTEGER,
    "increment" INTEGER NOT NULL DEFAULT 1,
    "priceBreaks" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WholesaleCatalogItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WholesaleDraftOrder" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "locationId" TEXT,
    "contactCustomerId" TEXT,
    "status" "WholesaleDraftStatus" NOT NULL DEFAULT 'OPEN',
    "source" TEXT NOT NULL DEFAULT 'ADMIN',
    "paymentTerms" "WholesalePaymentTerms" NOT NULL DEFAULT 'DUE_ON_RECEIPT',
    "depositPercent" INTEGER NOT NULL DEFAULT 0,
    "taxExempt" BOOLEAN NOT NULL DEFAULT false,
    "poNumber" TEXT,
    "note" TEXT,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shipping" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "orderId" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WholesaleDraftOrder_pkey" PRIMARY KEY ("id")
);

-- ── Indexes ───────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS "WholesaleCompany_storeId_status_idx" ON "WholesaleCompany"("storeId", "status");
CREATE INDEX IF NOT EXISTS "WholesaleCompany_storeId_name_idx" ON "WholesaleCompany"("storeId", "name");
CREATE INDEX IF NOT EXISTS "WholesaleCompanyLocation_companyId_idx" ON "WholesaleCompanyLocation"("companyId");
CREATE UNIQUE INDEX IF NOT EXISTS "WholesaleCompanyContact_customerId_key" ON "WholesaleCompanyContact"("customerId");
CREATE INDEX IF NOT EXISTS "WholesaleCompanyContact_companyId_idx" ON "WholesaleCompanyContact"("companyId");
CREATE INDEX IF NOT EXISTS "WholesaleCatalog_storeId_status_idx" ON "WholesaleCatalog"("storeId", "status");
CREATE INDEX IF NOT EXISTS "WholesaleCatalogLocation_locationId_idx" ON "WholesaleCatalogLocation"("locationId");
CREATE INDEX IF NOT EXISTS "WholesaleCatalogItem_catalogId_idx" ON "WholesaleCatalogItem"("catalogId");
CREATE INDEX IF NOT EXISTS "WholesaleCatalogItem_productId_idx" ON "WholesaleCatalogItem"("productId");
CREATE UNIQUE INDEX IF NOT EXISTS "WholesaleDraftOrder_code_key" ON "WholesaleDraftOrder"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "WholesaleDraftOrder_orderId_key" ON "WholesaleDraftOrder"("orderId");
CREATE INDEX IF NOT EXISTS "WholesaleDraftOrder_storeId_status_idx" ON "WholesaleDraftOrder"("storeId", "status");
CREATE INDEX IF NOT EXISTS "WholesaleDraftOrder_companyId_idx" ON "WholesaleDraftOrder"("companyId");
CREATE INDEX IF NOT EXISTS "Order_storeId_companyId_idx" ON "Order"("storeId", "companyId");
CREATE INDEX IF NOT EXISTS "WholesaleInquiry_companyId_idx" ON "WholesaleInquiry"("companyId");

-- ── Foreign keys (pg has no ADD CONSTRAINT IF NOT EXISTS) ─────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Order_companyId_fkey') THEN
    ALTER TABLE "Order" ADD CONSTRAINT "Order_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "WholesaleCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Order_companyLocationId_fkey') THEN
    ALTER TABLE "Order" ADD CONSTRAINT "Order_companyLocationId_fkey"
      FOREIGN KEY ("companyLocationId") REFERENCES "WholesaleCompanyLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleInquiry_companyId_fkey') THEN
    ALTER TABLE "WholesaleInquiry" ADD CONSTRAINT "WholesaleInquiry_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "WholesaleCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCompany_storeId_fkey') THEN
    ALTER TABLE "WholesaleCompany" ADD CONSTRAINT "WholesaleCompany_storeId_fkey"
      FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCompanyLocation_companyId_fkey') THEN
    ALTER TABLE "WholesaleCompanyLocation" ADD CONSTRAINT "WholesaleCompanyLocation_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "WholesaleCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCompanyContact_companyId_fkey') THEN
    ALTER TABLE "WholesaleCompanyContact" ADD CONSTRAINT "WholesaleCompanyContact_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "WholesaleCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCompanyContact_customerId_fkey') THEN
    ALTER TABLE "WholesaleCompanyContact" ADD CONSTRAINT "WholesaleCompanyContact_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCompanyContact_locationId_fkey') THEN
    ALTER TABLE "WholesaleCompanyContact" ADD CONSTRAINT "WholesaleCompanyContact_locationId_fkey"
      FOREIGN KEY ("locationId") REFERENCES "WholesaleCompanyLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCatalog_storeId_fkey') THEN
    ALTER TABLE "WholesaleCatalog" ADD CONSTRAINT "WholesaleCatalog_storeId_fkey"
      FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCatalogLocation_catalogId_fkey') THEN
    ALTER TABLE "WholesaleCatalogLocation" ADD CONSTRAINT "WholesaleCatalogLocation_catalogId_fkey"
      FOREIGN KEY ("catalogId") REFERENCES "WholesaleCatalog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCatalogLocation_locationId_fkey') THEN
    ALTER TABLE "WholesaleCatalogLocation" ADD CONSTRAINT "WholesaleCatalogLocation_locationId_fkey"
      FOREIGN KEY ("locationId") REFERENCES "WholesaleCompanyLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCatalogItem_catalogId_fkey') THEN
    ALTER TABLE "WholesaleCatalogItem" ADD CONSTRAINT "WholesaleCatalogItem_catalogId_fkey"
      FOREIGN KEY ("catalogId") REFERENCES "WholesaleCatalog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleCatalogItem_productId_fkey') THEN
    ALTER TABLE "WholesaleCatalogItem" ADD CONSTRAINT "WholesaleCatalogItem_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleDraftOrder_storeId_fkey') THEN
    ALTER TABLE "WholesaleDraftOrder" ADD CONSTRAINT "WholesaleDraftOrder_storeId_fkey"
      FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleDraftOrder_companyId_fkey') THEN
    ALTER TABLE "WholesaleDraftOrder" ADD CONSTRAINT "WholesaleDraftOrder_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "WholesaleCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleDraftOrder_locationId_fkey') THEN
    ALTER TABLE "WholesaleDraftOrder" ADD CONSTRAINT "WholesaleDraftOrder_locationId_fkey"
      FOREIGN KEY ("locationId") REFERENCES "WholesaleCompanyLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WholesaleDraftOrder_orderId_fkey') THEN
    ALTER TABLE "WholesaleDraftOrder" ADD CONSTRAINT "WholesaleDraftOrder_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── Draft-order code counter (same CodeSequence row-lock as WS- references) ──
INSERT INTO "CodeSequence" ("key", "nextValue", "updatedAt")
VALUES ('wholesale-draft', 1001, NOW())
ON CONFLICT ("key") DO NOTHING;
