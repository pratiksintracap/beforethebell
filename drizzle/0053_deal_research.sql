CREATE TABLE "deal_research" (
	"id" serial PRIMARY KEY NOT NULL,
	"deal_id" integer NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"data" jsonb,
	"error" text,
	"user_id" integer,
	"who" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "deal_research_deal_idx" ON "deal_research" USING btree ("deal_id","kind");