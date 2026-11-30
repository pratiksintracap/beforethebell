/*
 * Land Desk (warehousing and industrial land) inside Before the Bell. Moved from land.sintracap.in in Dec 2026; the
 * tables keep Land Desk's ids, prefixed land_. Desk only: no investor-facing code reads any land_ table
 * (tests/land-guard-static.test.ts). Each land deal also has a row in Before the Bell's deals table (deals.land = true,
 * deals.land_deal_id) so it sits on the desk pipeline with an owner, tasks and notes.
 */
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  timestamp,
  numeric,
  integer,
  boolean,
  date,
  jsonb,
  bigserial,
  uniqueIndex,
  index,
  doublePrecision,
} from "drizzle-orm/pg-core";

/*
 * Units, everywhere:
 *  - Land area is stored in square metres (numeric). Screens show acres and hectare-are (H.R.), as on a 7/12.
 *  - Money is stored in rupees, numeric(18,2). Rates are rupees per acre.
 *  - Coordinates are WGS84 (longitude, latitude); polygons are GeoJSON.
 */


const ts = (name: string) => timestamp(name, { withTimezone: true });
const area = (name: string) => numeric(name, { precision: 14, scale: 2 });
const money = (name: string) => numeric(name, { precision: 18, scale: 2 });
const pct = (name: string) => numeric(name, { precision: 6, scale: 2 });

// ---------- Enums ----------


export const dealStage = pgEnum("land_deal_stage", [
  "sourcing_dd",
  "pre_lock",
  "aggregation",
  "token",
  "title_dd_zoning",
  "post_dd_investment",
  "exit",
  "dropped",
]);
export const dealRole = pgEnum("land_deal_role", ["advisory", "capital", "both", "undecided"]);
export const feeStatus = pgEnum("land_fee_status", ["not_discussed", "in_discussion", "agreed"]);

export const tenureClass = pgEnum("land_tenure_class", [
  "unknown",
  "class_1", // occupant class I: freely transferable
  "class_2", // occupant class II / new and restricted tenure: needs permission and nazrana
  "government", // government / gairan / gaothan
  "tribal", // section 36/36A MLRC
  "inam_watan",
  "tenancy", // tenant purchaser, 32M, kul
]);
export const naStatus = pgEnum("land_na_status", ["unknown", "not_needed", "needed", "applied", "granted"]);
export const mojaniStatus = pgEnum("land_mojani_status", ["unknown", "not_applied", "applied", "done", "disputed"]);
export const aggStatus = pgEnum("land_agg_status", ["identified", "in_talks", "agreed", "token_paid", "registered", "holdout", "dropped"]);
export const riskLevel = pgEnum("land_risk_level", ["low", "medium", "high"]);
export const consentStatus = pgEnum("land_consent_status", ["unknown", "not_approached", "in_talks", "consented", "refused"]);
export const signingStatus = pgEnum("land_signing_status", ["not_signed", "mou", "token", "agreement_to_sell", "sale_deed", "poa"]);

export const docType = pgEnum("land_doc_type", [
  "seven_twelve",
  "mutation_extract",
  "index_ii",
  "title_deed",
  "na_order",
  "zone_certificate",
  "dp_rp_extract",
  "fmb_village_map",
  "mojani_map",
  "cad_layout",
  "kml",
  "contour_survey",
  "search_report",
  "title_opinion",
  "encumbrance",
  "litigation",
  "kyc",
  "mou_agreement",
  "token_receipt",
  "photo",
  "chat_export",
  "other",
]);
export const docSource = pgEnum("land_doc_source", ["chat", "drive", "email", "upload", "agent"]);

export const checkModule = pgEnum("land_check_module", ["boundary", "contour", "title", "road", "zoning", "utilities", "commercial"]);
export const checkStatus = pgEnum("land_check_status", ["green", "amber", "red"]);

export const pitchStage = pgEnum("land_pitch_stage", ["teaser_sent", "nda", "im_sent", "site_visit", "loi", "term_sheet", "closed", "passed"]);
export const outputKind = pgEnum("land_output_kind", ["teaser", "im", "site_map", "kml", "data_room"]);
export const benchmarkKind = pgEnum("land_benchmark_kind", ["asking", "agreed", "registered", "fund_bid"]);
export const chaserStatus = pgEnum("land_chaser_status", ["open", "requested", "received", "not_available"]);
export const intakeStatus = pgEnum("land_intake_status", ["new", "matched", "ignored"]);

// ---------- Access ----------

export const activityLog = pgTable("land_activity_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: ts("at").notNull().defaultNow(),
    actorUserId: integer("actor_user_id"), // the Before the Bell desk user
    actor: text("actor").notNull(), // "owner" | "agent" | "auth" | "system"
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    dealId: uuid("deal_id"),
    details: jsonb("details"),
  },
  (t) => [index("land_activity_deal_idx").on(t.dealId, t.at)],
);

// ---------- People who bring land ----------

export const brokers = pgTable("land_brokers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  firm: text("firm"),
  phone: text("phone"),
  email: text("email"),
  area: text("area"), // the belt they work, e.g. "Bhiwandi east"
  notes: text("notes"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------- Deals ----------

export const deals = pgTable("land_deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(), // RE · Corridor-Village-Acres
    corridor: text("corridor"),
    state: text("state").notNull().default("Maharashtra"),
    district: text("district"),
    taluka: text("taluka"),
    village: text("village"),
    targetAcres: numeric("target_acres", { precision: 10, scale: 2 }),
    brokerId: uuid("broker_id").references(() => brokers.id, { onDelete: "set null" }),
    introducedOn: date("introduced_on"),
    stage: dealStage("stage").notNull().default("sourcing_dd"),
    stageChangedAt: ts("stage_changed_at").notNull().defaultNow(),
    droppedReason: text("dropped_reason"),
    summary: text("summary"),
    // Asking price as quoted to us
    askRatePerAcre: money("ask_rate_per_acre"),
    // Our role and economics
    role: dealRole("role").notNull().default("undecided"),
    feePct: pct("fee_pct"),
    feePayer: text("fee_payer"),
    feeBase: text("fee_base"),
    feeStatus: feeStatus("fee_status").notNull().default("not_discussed"),
    ownCapital: money("own_capital"),
    investorCapital: money("investor_capital"),
    entryRatePerAcre: money("entry_rate_per_acre"),
    investors: text("investors"),
    // Map anchor (deal pin before parcels are drawn)
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    // Site inputs used by the vetting modules (see src/server/vetting/site.ts for the shape)
    site: jsonb("site").notNull().default({}),
    archived: boolean("archived").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("land_deals_stage_idx").on(t.stage), index("land_deals_village_idx").on(t.village)],
);

/** One survey / gat number (with hissa) inside a deal. */
export const parcels = pgTable("land_parcels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
    surveyNo: text("survey_no").notNull(), // e.g. "45/2A" (gat or survey no. with hissa)
    village: text("village"), // when it differs from the deal's village
    area712Sqm: area("area_712_sqm"), // area per the 7/12
    potKharabaSqm: area("pot_kharaba_sqm"), // uncultivable portion recorded on the 7/12
    areaMappedSqm: area("area_mapped_sqm"), // computed from the polygon
    areaMeasuredSqm: area("area_measured_sqm"), // per government measurement (mojani)
    tenure: tenureClass("tenure").notNull().default("unknown"),
    zone: text("zone"),
    naStatus: naStatus("na_status").notNull().default("unknown"),
    mojaniStatus: mojaniStatus("mojani_status").notNull().default("unknown"),
    aggStatus: aggStatus("agg_status").notNull().default("identified"),
    agreedRatePerAcre: money("agreed_rate_per_acre"),
    holdoutRisk: riskLevel("holdout_risk"),
    holdoutReason: text("holdout_reason"),
    encumbrances: text("encumbrances"), // charges, "other rights" column entries
    polygon: jsonb("polygon"), // GeoJSON Polygon / MultiPolygon
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("land_parcels_deal_survey_uq").on(t.dealId, t.surveyNo), index("land_parcels_survey_idx").on(t.surveyNo)],
);

export const owners = pgTable("land_owners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    parcelId: uuid("parcel_id").notNull().references(() => parcels.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nameNormalised: text("name_normalised").notNull(), // for cross-deal matching
    share: text("share"), // as recorded, e.g. "0.40 H.R." or "1/3"
    relation: text("relation"), // legal heir of X, co-owner, POA holder…
    isMinor: boolean("is_minor").notNull().default(false),
    deceased: boolean("deceased").notNull().default(false),
    consent: consentStatus("consent").notNull().default("unknown"),
    signing: signingStatus("signing").notNull().default("not_signed"),
    kycDone: boolean("kyc_done").notNull().default(false),
    contactRoute: text("contact_route"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("land_owners_name_idx").on(t.nameNormalised)],
);

/** Title chain: one row per mutation (ferfar) entry or registered document, oldest first. */
export const titleEntries = pgTable("land_title_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    parcelId: uuid("parcel_id").notNull().references(() => parcels.id, { onDelete: "cascade" }),
    entryNo: text("entry_no"), // mutation entry number or document number
    entryDate: date("entry_date"),
    kind: text("kind").notNull(), // sale, inheritance, partition, gift, charge, release, tenancy, court order, NA…
    fromParties: text("from_parties"),
    toParties: text("to_parties"),
    certified: boolean("certified"), // mutation certified (pramanit) or not
    documentId: uuid("document_id"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("land_title_parcel_idx").on(t.parcelId, t.entryDate)],
);

// ---------- Documents ----------

export const documents = pgTable("land_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }), // null while in the intake queue
    parcelId: uuid("parcel_id").references(() => parcels.id, { onDelete: "set null" }),
    filename: text("filename").notNull(),
    type: docType("type").notNull().default("other"),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    source: docSource("source").notNull(),
    sourceRef: text("source_ref"), // drive file id, email message id, chat name
    language: text("language"), // mr, hi, gu, en
    summary: text("summary"), // plain-English summary / translation
    extracted: jsonb("extracted"), // fields pulled out, each with page reference
    confirmed: boolean("confirmed").notNull().default(false),
    duplicateOf: uuid("duplicate_of"),
    intakeStatus: intakeStatus("intake_status").notNull().default("matched"),
    intakeNote: text("intake_note"),
    uploadedAt: ts("uploaded_at").notNull().defaultNow(),
  },
  (t) => [index("land_documents_deal_idx").on(t.dealId), index("land_documents_sha_idx").on(t.sha256)],
);

// ---------- Vetting ----------

/** One checklist line. Rows are created from the catalogue in src/server/vetting/catalogue.ts. */
export const checks = pgTable("land_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
    module: checkModule("module").notNull(),
    itemKey: text("item_key").notNull(),
    status: checkStatus("status").notNull().default("amber"),
    value: text("value"), // the finding, e.g. "12 m village road, legal access on 7/12"
    evidence: text("evidence"), // where it comes from (document, page, source URL)
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    auto: boolean("auto").notNull().default(false), // set by a rule rather than by hand
    overrideReason: text("override_reason"), // a red cleared by Pratik, with his reason
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("land_checks_deal_item_uq").on(t.dealId, t.itemKey)],
);

// ---------- Buyers ----------

export const funds = pgTable("land_funds", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  website: text("website"),
  /** Buy-box: see src/server/funds.ts for the shape. */
  buyBox: jsonb("buy_box").notNull().default({}),
  buyBoxSource: text("buy_box_source"), // where the criteria come from, and when
  notes: text("notes"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const fundContacts = pgTable("land_fund_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  fundId: uuid("fund_id").notNull().references(() => funds.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  role: text("role"),
  email: text("email"),
  phone: text("phone"),
  preferredRoute: text("preferred_route"), // e.g. "send all land to proposals@ with their form"
  notes: text("notes"),
});

export const pitches = pgTable("land_pitches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
    fundId: uuid("fund_id").notNull().references(() => funds.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => fundContacts.id, { onDelete: "set null" }),
    stage: pitchStage("stage").notNull().default("teaser_sent"),
    stageChangedAt: ts("stage_changed_at").notNull().defaultNow(),
    passReason: text("pass_reason"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("land_pitches_deal_fund_uq").on(t.dealId, t.fundId)],
);

/** Every buyer-facing file generated, kept so the pitch history shows exactly what went out. */
export const outputs = pgTable("land_outputs", {
  id: uuid("id").primaryKey().defaultRandom(),
  dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
  pitchId: uuid("pitch_id").references(() => pitches.id, { onDelete: "set null" }),
  kind: outputKind("kind").notNull(),
  version: integer("version").notNull(),
  filename: text("filename").notNull(),
  storageKey: text("storage_key").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  leakCheck: jsonb("leak_check").notNull(), // what the leak guard scanned and found
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------- Shared intelligence ----------

export const benchmarks = pgTable("land_benchmarks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    village: text("village").notNull(),
    taluka: text("taluka"),
    corridor: text("corridor"),
    kind: benchmarkKind("kind").notNull(),
    ratePerAcre: money("rate_per_acre").notNull(),
    observedOn: date("observed_on").notNull(),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    source: text("source"),
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("land_benchmarks_village_idx").on(t.village)],
);

/** Every problem found on any deal, and how it was resolved: checked against every new deal. */
export const redFlags = pgTable("land_red_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    parcelId: uuid("parcel_id").references(() => parcels.id, { onDelete: "set null" }),
    village: text("village"),
    surveyNo: text("survey_no"),
    ownerName: text("owner_name"),
    category: text("category").notNull(), // tenancy, heirs, nala, HT line, litigation, class II…
    description: text("description").notNull(),
    resolution: text("resolution"),
    resolved: boolean("resolved").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("land_red_flags_village_idx").on(t.village)],
);

export const infraProjects = pgTable("land_infra_projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // expressway, ring road, rail, MIDC, metro, airport, logistics park
  status: text("status"), // proposed, notified, under construction, operational
  authority: text("authority"),
  geometry: jsonb("geometry"), // GeoJSON point / line / polygon
  sourceUrl: text("source_url"),
  notes: text("notes"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Fixed reference points for distance checks (NH-48, Samruddhi interchanges, JNPT, airports, rail). */
export const nodes = pgTable("land_nodes", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  kind: text("kind").notNull(), // highway, expressway_interchange, port, airport, rail, midc
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
});

// ---------- Follow-ups ----------

export const chasers = pgTable("land_chasers", {
  id: uuid("id").primaryKey().defaultRandom(),
  dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
  docType: docType("doc_type").notNull(),
  surveyNo: text("survey_no"),
  askFrom: text("ask_from"), // broker, seller, counsel, surveyor
  promisedOn: date("promised_on"), // when the broker said he would send it
  status: chaserStatus("status").notNull().default("open"),
  draft: text("draft"), // WhatsApp / email text, never sent automatically
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Stored files (7/12s, DWG, PDFs, photos), base64. Read only through lib/land/server/storage.ts after the desk check. */
export const blobs = pgTable("land_blobs", {
  key: text("key").primaryKey(),
  data: text("data").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
