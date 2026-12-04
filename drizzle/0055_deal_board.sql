ALTER TABLE "deals" ADD COLUMN "board" text;--> statement-breakpoint
UPDATE "deals" SET "board" = 'sme' WHERE "board" IS NULL AND ("category" ILIKE '%sme%' OR "listing_note" ILIKE '%sme%' OR "listing_note" ILIKE '%emerge%' OR "listing_label" ILIKE '%sme%');--> statement-breakpoint
UPDATE "deals" SET "board" = 'main' WHERE "board" IS NULL AND ("listing_note" ILIKE '%main%' OR "listing_label" ILIKE '%main%');
