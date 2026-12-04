ALTER TABLE "deals" ADD COLUMN "issue" text;--> statement-breakpoint
UPDATE "deals" SET "issue" = 'secondary' WHERE "issue" IS NULL AND "listed" = false AND "debt" = false AND "land" = false AND "category" ILIKE '%secondary%';--> statement-breakpoint
UPDATE "deals" SET "issue" = 'primary' WHERE "issue" IS NULL AND "listed" = false AND "debt" = false AND "land" = false AND ("category" ILIKE '%primary%' OR "category" ILIKE '%growth%');
