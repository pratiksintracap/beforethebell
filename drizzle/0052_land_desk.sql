CREATE TYPE "public"."land_agg_status" AS ENUM('identified', 'in_talks', 'agreed', 'token_paid', 'registered', 'holdout', 'dropped');--> statement-breakpoint
CREATE TYPE "public"."land_benchmark_kind" AS ENUM('asking', 'agreed', 'registered', 'fund_bid');--> statement-breakpoint
CREATE TYPE "public"."land_chaser_status" AS ENUM('open', 'requested', 'received', 'not_available');--> statement-breakpoint
CREATE TYPE "public"."land_check_module" AS ENUM('boundary', 'contour', 'title', 'road', 'zoning', 'utilities', 'commercial');--> statement-breakpoint
CREATE TYPE "public"."land_check_status" AS ENUM('green', 'amber', 'red');--> statement-breakpoint
CREATE TYPE "public"."land_consent_status" AS ENUM('unknown', 'not_approached', 'in_talks', 'consented', 'refused');--> statement-breakpoint
CREATE TYPE "public"."land_deal_role" AS ENUM('advisory', 'capital', 'both', 'undecided');--> statement-breakpoint
CREATE TYPE "public"."land_deal_stage" AS ENUM('sourcing_dd', 'pre_lock', 'aggregation', 'token', 'title_dd_zoning', 'post_dd_investment', 'exit', 'dropped');--> statement-breakpoint
CREATE TYPE "public"."land_doc_source" AS ENUM('chat', 'drive', 'email', 'upload', 'agent');--> statement-breakpoint
CREATE TYPE "public"."land_doc_type" AS ENUM('seven_twelve', 'mutation_extract', 'index_ii', 'title_deed', 'na_order', 'zone_certificate', 'dp_rp_extract', 'fmb_village_map', 'mojani_map', 'cad_layout', 'kml', 'contour_survey', 'search_report', 'title_opinion', 'encumbrance', 'litigation', 'kyc', 'mou_agreement', 'token_receipt', 'photo', 'chat_export', 'other');--> statement-breakpoint
CREATE TYPE "public"."land_fee_status" AS ENUM('not_discussed', 'in_discussion', 'agreed');--> statement-breakpoint
CREATE TYPE "public"."land_intake_status" AS ENUM('new', 'matched', 'ignored');--> statement-breakpoint
CREATE TYPE "public"."land_mojani_status" AS ENUM('unknown', 'not_applied', 'applied', 'done', 'disputed');--> statement-breakpoint
CREATE TYPE "public"."land_na_status" AS ENUM('unknown', 'not_needed', 'needed', 'applied', 'granted');--> statement-breakpoint
CREATE TYPE "public"."land_output_kind" AS ENUM('teaser', 'im', 'site_map', 'kml', 'data_room');--> statement-breakpoint
CREATE TYPE "public"."land_pitch_stage" AS ENUM('teaser_sent', 'nda', 'im_sent', 'site_visit', 'loi', 'term_sheet', 'closed', 'passed');--> statement-breakpoint
CREATE TYPE "public"."land_risk_level" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."land_signing_status" AS ENUM('not_signed', 'mou', 'token', 'agreement_to_sell', 'sale_deed', 'poa');--> statement-breakpoint
CREATE TYPE "public"."land_tenure_class" AS ENUM('unknown', 'class_1', 'class_2', 'government', 'tribal', 'inam_watan', 'tenancy');--> statement-breakpoint
CREATE TABLE "land_activity_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_user_id" integer,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"deal_id" uuid,
	"details" jsonb
);
--> statement-breakpoint
CREATE TABLE "land_benchmarks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"village" text NOT NULL,
	"taluka" text,
	"corridor" text,
	"kind" "land_benchmark_kind" NOT NULL,
	"rate_per_acre" numeric(18, 2) NOT NULL,
	"observed_on" date NOT NULL,
	"deal_id" uuid,
	"source" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_blobs" (
	"key" text PRIMARY KEY NOT NULL,
	"data" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_brokers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"firm" text,
	"phone" text,
	"email" text,
	"area" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_chasers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"doc_type" "land_doc_type" NOT NULL,
	"survey_no" text,
	"ask_from" text,
	"promised_on" date,
	"status" "land_chaser_status" DEFAULT 'open' NOT NULL,
	"draft" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"module" "land_check_module" NOT NULL,
	"item_key" text NOT NULL,
	"status" "land_check_status" DEFAULT 'amber' NOT NULL,
	"value" text,
	"evidence" text,
	"document_id" uuid,
	"auto" boolean DEFAULT false NOT NULL,
	"override_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"corridor" text,
	"state" text DEFAULT 'Maharashtra' NOT NULL,
	"district" text,
	"taluka" text,
	"village" text,
	"target_acres" numeric(10, 2),
	"broker_id" uuid,
	"introduced_on" date,
	"stage" "land_deal_stage" DEFAULT 'sourcing_dd' NOT NULL,
	"stage_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dropped_reason" text,
	"summary" text,
	"ask_rate_per_acre" numeric(18, 2),
	"role" "land_deal_role" DEFAULT 'undecided' NOT NULL,
	"fee_pct" numeric(6, 2),
	"fee_payer" text,
	"fee_base" text,
	"fee_status" "land_fee_status" DEFAULT 'not_discussed' NOT NULL,
	"own_capital" numeric(18, 2),
	"investor_capital" numeric(18, 2),
	"entry_rate_per_acre" numeric(18, 2),
	"investors" text,
	"lat" double precision,
	"lng" double precision,
	"site" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "land_deals_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "land_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid,
	"parcel_id" uuid,
	"filename" text NOT NULL,
	"type" "land_doc_type" DEFAULT 'other' NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"source" "land_doc_source" NOT NULL,
	"source_ref" text,
	"language" text,
	"summary" text,
	"extracted" jsonb,
	"confirmed" boolean DEFAULT false NOT NULL,
	"duplicate_of" uuid,
	"intake_status" "land_intake_status" DEFAULT 'matched' NOT NULL,
	"intake_note" text,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_fund_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fund_id" uuid NOT NULL,
	"name" text NOT NULL,
	"role" text,
	"email" text,
	"phone" text,
	"preferred_route" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "land_funds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"website" text,
	"buy_box" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"buy_box_source" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "land_funds_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "land_infra_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"status" text,
	"authority" text,
	"geometry" jsonb,
	"source_url" text,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	CONSTRAINT "land_nodes_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "land_outputs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"pitch_id" uuid,
	"kind" "land_output_kind" NOT NULL,
	"version" integer NOT NULL,
	"filename" text NOT NULL,
	"storage_key" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"leak_check" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_owners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parcel_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_normalised" text NOT NULL,
	"share" text,
	"relation" text,
	"is_minor" boolean DEFAULT false NOT NULL,
	"deceased" boolean DEFAULT false NOT NULL,
	"consent" "land_consent_status" DEFAULT 'unknown' NOT NULL,
	"signing" "land_signing_status" DEFAULT 'not_signed' NOT NULL,
	"kyc_done" boolean DEFAULT false NOT NULL,
	"contact_route" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_parcels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"survey_no" text NOT NULL,
	"village" text,
	"area_712_sqm" numeric(14, 2),
	"pot_kharaba_sqm" numeric(14, 2),
	"area_mapped_sqm" numeric(14, 2),
	"area_measured_sqm" numeric(14, 2),
	"tenure" "land_tenure_class" DEFAULT 'unknown' NOT NULL,
	"zone" text,
	"na_status" "land_na_status" DEFAULT 'unknown' NOT NULL,
	"mojani_status" "land_mojani_status" DEFAULT 'unknown' NOT NULL,
	"agg_status" "land_agg_status" DEFAULT 'identified' NOT NULL,
	"agreed_rate_per_acre" numeric(18, 2),
	"holdout_risk" "land_risk_level",
	"holdout_reason" text,
	"encumbrances" text,
	"polygon" jsonb,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_pitches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"fund_id" uuid NOT NULL,
	"contact_id" uuid,
	"stage" "land_pitch_stage" DEFAULT 'teaser_sent' NOT NULL,
	"stage_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pass_reason" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_red_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid,
	"parcel_id" uuid,
	"village" text,
	"survey_no" text,
	"owner_name" text,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"resolution" text,
	"resolved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "land_title_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parcel_id" uuid NOT NULL,
	"entry_no" text,
	"entry_date" date,
	"kind" text NOT NULL,
	"from_parties" text,
	"to_parties" text,
	"certified" boolean,
	"document_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "land" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN "land_deal_id" uuid;--> statement-breakpoint
ALTER TABLE "land_benchmarks" ADD CONSTRAINT "land_benchmarks_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_chasers" ADD CONSTRAINT "land_chasers_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_checks" ADD CONSTRAINT "land_checks_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_checks" ADD CONSTRAINT "land_checks_document_id_land_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."land_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_deals" ADD CONSTRAINT "land_deals_broker_id_land_brokers_id_fk" FOREIGN KEY ("broker_id") REFERENCES "public"."land_brokers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_documents" ADD CONSTRAINT "land_documents_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_documents" ADD CONSTRAINT "land_documents_parcel_id_land_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."land_parcels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_fund_contacts" ADD CONSTRAINT "land_fund_contacts_fund_id_land_funds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."land_funds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_outputs" ADD CONSTRAINT "land_outputs_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_outputs" ADD CONSTRAINT "land_outputs_pitch_id_land_pitches_id_fk" FOREIGN KEY ("pitch_id") REFERENCES "public"."land_pitches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_owners" ADD CONSTRAINT "land_owners_parcel_id_land_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."land_parcels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_parcels" ADD CONSTRAINT "land_parcels_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_pitches" ADD CONSTRAINT "land_pitches_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_pitches" ADD CONSTRAINT "land_pitches_fund_id_land_funds_id_fk" FOREIGN KEY ("fund_id") REFERENCES "public"."land_funds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_pitches" ADD CONSTRAINT "land_pitches_contact_id_land_fund_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."land_fund_contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_red_flags" ADD CONSTRAINT "land_red_flags_deal_id_land_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."land_deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_red_flags" ADD CONSTRAINT "land_red_flags_parcel_id_land_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."land_parcels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "land_title_entries" ADD CONSTRAINT "land_title_entries_parcel_id_land_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "public"."land_parcels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "land_activity_deal_idx" ON "land_activity_log" USING btree ("deal_id","at");--> statement-breakpoint
CREATE INDEX "land_benchmarks_village_idx" ON "land_benchmarks" USING btree ("village");--> statement-breakpoint
CREATE UNIQUE INDEX "land_checks_deal_item_uq" ON "land_checks" USING btree ("deal_id","item_key");--> statement-breakpoint
CREATE INDEX "land_deals_stage_idx" ON "land_deals" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "land_deals_village_idx" ON "land_deals" USING btree ("village");--> statement-breakpoint
CREATE INDEX "land_documents_deal_idx" ON "land_documents" USING btree ("deal_id");--> statement-breakpoint
CREATE INDEX "land_documents_sha_idx" ON "land_documents" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "land_owners_name_idx" ON "land_owners" USING btree ("name_normalised");--> statement-breakpoint
CREATE UNIQUE INDEX "land_parcels_deal_survey_uq" ON "land_parcels" USING btree ("deal_id","survey_no");--> statement-breakpoint
CREATE INDEX "land_parcels_survey_idx" ON "land_parcels" USING btree ("survey_no");--> statement-breakpoint
CREATE UNIQUE INDEX "land_pitches_deal_fund_uq" ON "land_pitches" USING btree ("deal_id","fund_id");--> statement-breakpoint
CREATE INDEX "land_red_flags_village_idx" ON "land_red_flags" USING btree ("village");--> statement-breakpoint
CREATE INDEX "land_title_parcel_idx" ON "land_title_entries" USING btree ("parcel_id","entry_date");--> statement-breakpoint
ALTER TABLE "deals" DROP CONSTRAINT IF EXISTS "deals_land_desk_only";--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_land_desk_only" CHECK (NOT "land" OR "phase" = 'preparing');
