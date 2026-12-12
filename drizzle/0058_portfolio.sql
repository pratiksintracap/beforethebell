CREATE TABLE "portfolio_actions" (
	"id" serial PRIMARY KEY NOT NULL,
	"portfolio_id" integer NOT NULL,
	"title" text NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"stage" text DEFAULT 'identified' NOT NULL,
	"owner_id" integer,
	"next_step" text,
	"due_on" text,
	"outcome" text,
	"note" text,
	"created_by" text,
	"reminded_on" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "portfolio_companies" (
	"id" serial PRIMARY KEY NOT NULL,
	"company" text NOT NULL,
	"holding_pct" double precision,
	"deal_match" text,
	"contact" text,
	"owner_id" integer,
	"note" text,
	"status" text DEFAULT 'active' NOT NULL,
	"sort" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "portfolio_actions_company_idx" ON "portfolio_actions" USING btree ("portfolio_id","stage");--> statement-breakpoint
CREATE INDEX "portfolio_actions_owner_idx" ON "portfolio_actions" USING btree ("owner_id","due_on");--> statement-breakpoint
CREATE UNIQUE INDEX "portfolio_companies_company_uq" ON "portfolio_companies" USING btree ("company");