CREATE TABLE "outreach" (
	"id" serial PRIMARY KEY NOT NULL,
	"deal_id" integer NOT NULL,
	"interest_id" integer NOT NULL,
	"office_id" integer,
	"to_name" text NOT NULL,
	"to_email" text,
	"step" integer NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text NOT NULL,
	"due_on" text,
	"approved_by" text,
	"approver_id" integer,
	"skip_reason" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "outreach_deal_idx" ON "outreach" USING btree ("deal_id");--> statement-breakpoint
CREATE INDEX "outreach_status_idx" ON "outreach" USING btree ("status","due_on");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_interest_step_uq" ON "outreach" USING btree ("interest_id","step");