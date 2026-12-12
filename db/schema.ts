import { uuid, pgTable, serial, text, integer, boolean, timestamp, jsonb, uniqueIndex, index, numeric, doublePrecision, real } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { PHASE_SQL, type Phase } from "@/lib/phase";
import type { RoomContent, IpoProgress } from "@/lib/types";
import type { Source } from "@/lib/source";

/** What the desk records about a listed company (After the Bell). */
/** A debt deal (desk only): a loan, NCD, CP or other facility the desk arranges for a borrower. */
export type DebtInfo = { borrowerType?: string; sector?: string; facility?: string; amountCr?: number | null; tenorMonths?: number | null; rateBand?: string;
  security?: string; purpose?: string; side?: string; lenders?: string; counterparty?: string; source?: string; rating?: string };
export type ListedInfo = { exchange?: string; ticker?: string; isin?: string; sector?: string; dealType?: string; side?: string;
  sizeCr?: number | null; price?: string; marketCap?: string; counterparty?: string; source?: string };

// A family office (the investing entity). Several users can belong to one office.
export const offices = pgTable("offices", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),                 // "Mehta Family Office"
  category: text("category"),                   // Individual, HUF, Private company, LLP, Trust, ...
  investorType: text("investor_type").notNull().default("family_office"), // family_office | fund | individual
  declaration: text("declaration"),             // individuals: "accredited" or "risk_ack" (older rows: "min_ticket_25l"), as declared at registration
  residency: text("residency"),
  ticket: text("ticket"),
  entityName: text("entity_name"),              // investing entity, as on PAN
  pan: text("pan"),                             // full PAN, visible to admins only
  panName: text("pan_name"),
  // registered -> pan_submitted -> verified | rejected  (PAN check)
  status: text("status").notNull().default("registered"),
  // pending -> approved | rejected  (the desk's approval of the office)
  approval: text("approval").notNull().default("pending"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  consents: jsonb("consents").$type<Record<string, boolean>>().default({}),
  sectors: jsonb("sectors").$type<string[]>().default([]),
  // investment profile, kept by the office
  aum: text("aum"),                             // assets under management, as a band
  city: text("city"),
  website: text("website"),
  structures: jsonb("structures").$type<string[]>().default([]),
  horizon: text("horizon"),
  thesis: text("thesis"),
  coLead: boolean("co_lead").notNull().default(false),
  profileAt: timestamp("profile_at", { withTimezone: true }),
  notes: text("notes"),                         // admin notes
  // registered: signed up on the site (or through a desk invite). desk: added by the desk by hand or CSV, with no registration
  // link sent; the people are in contact* below rather than users, so nobody can sign in as this office until they register.
  origin: text("origin").notNull().default("registered"),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  addedBy: text("added_by"),
  addedById: integer("added_by_id"),            // who on the desk added it: an analyst sees only their own desk-added investors
  // Marketing: where the office first came from (utm tags, referrer, landing page), its own invite code, and who referred it.
  source: jsonb("source").$type<Source>(),
  refCode: text("ref_code"),
  referredBy: integer("referred_by"),
  referredByUserId: integer("referred_by_user_id"),   // at a partner firm: the person (relationship manager) whose link brought this office
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("offices_ref_code_uq").on(t.refCode)]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  role: text("role").notNull().default("member"),        // member | admin (super admin) | analyst | promoter
  promoterDealId: integer("promoter_deal_id"),            // role promoter: the one company they see in the founder portal
  intent: text("intent"),                                 // the deal slug they registered from; they land on it once approved
  officeRole: text("office_role"),                        // Principal, CIO, CA ...
  rights: text("rights").notNull().default("View, comment, commit"),
  officeId: integer("office_id").references(() => offices.id),
  passwordHash: text("password_hash").notNull(),
  disabled: boolean("disabled").notNull().default(false),
  sessionVersion: integer("session_version").notNull().default(0), // bump to sign the user out everywhere
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  refCode: text("ref_code"),                              // a person's own invite code, made for people at a partner firm
}, (t) => [uniqueIndex("users_email_uq").on(t.email), uniqueIndex("users_ref_code_uq").on(t.refCode)]);

// Viewers an office has invited; they join the office when they register with that email.
export const invites = pgTable("invites", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull().references(() => offices.id),
  email: text("email").notNull(),
  rights: text("rights").notNull().default("View"),
  invitedBy: integer("invited_by").references(() => users.id),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const deals = pgTable("deals", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull(),
  company: text("company").notNull(),           // shown only inside the room
  title: text("title").notNull(),               // anonymised public title (sector)
  category: text("category").notNull(),         // Pre-IPO primary | Pre-IPO secondary | Growth round
  // The lifecycle (MODEL.md §3): the only field that says where a deal is. The five columns marked "from phase"
  // are computed by the database and cannot be written.
  phase: text("phase").$type<Phase>().notNull().default("preparing"),
  stage: text("stage").notNull().generatedAlwaysAs(sql.raw(PHASE_SQL.stage)),   // from phase: the tag on the card
  status: text("status").notNull().generatedAlwaysAs(sql.raw(PHASE_SQL.status)), // from phase: the status line
  headline: text("headline").notNull(),         // anonymised one-liner
  listingLabel: text("listing_label").notNull(),// "Sept 2028" or "To be confirmed"
  listingMonth: text("listing_month"),          // "2028-09" for the runway and sorting
  listingNote: text("listing_note"),            // "main board"
  priority: text("priority"),                   // desk only: "p1" (push now) | "p2" (working) | "p3" (parked) | null not set
  board: text("board"),                         // where it will list: "main" (NSE/BSE main board) | "sme" (NSE Emerge / BSE SME) | null not decided
  issue: text("issue"),                         // what the money buys: "primary" (new shares, money to the company) | "secondary" (existing shares from holders) | "mixed" | null
  roundLabel: text("round_label"),              // gated: "₹50 Cr"
  preMoney: text("pre_money"),                  // gated: "₹1,200 Cr"
  peLabel: text("pe_label"),                    // gated: "35x · 18x"
  minTicket: text("min_ticket"),                // gated: "₹1 Cr"
  open: boolean("open").notNull().generatedAlwaysAs(sql.raw(PHASE_SQL.open)),             // from phase: the NDA can be signed
  published: boolean("published").notNull().generatedAlwaysAs(sql.raw(PHASE_SQL.published)), // from phase: on the public shelf
  sort: integer("sort").notNull().default(100),
  art: text("art"),                             // inline SVG for the card
  score: doublePrecision("score"),               // Desk Score out of 10, set by the desk (proprietary)
  scoreParts: jsonb("score_parts").$type<import("@/lib/score").ScoreParts>(), // the rubric marks behind the score (desk only)
  publicRisks: jsonb("public_risks").$type<string[]>().notNull().default([]),
  asOf: text("as_of"),                          // "11 Oct 2026"
  ndaVersion: text("nda_version").notNull().default("2026-10-12"),
  room: jsonb("room").$type<RoomContent>().notNull(),
  roundCr: doublePrecision("round_cr"),                       // round size in ₹ crore, for the allocation book
  ipo: jsonb("ipo").$type<IpoProgress>().notNull().default({}), // the road to listing, shown to holders
  promoterDemand: boolean("promoter_demand").notNull().default(false), // the founder portal shows the total indicated
  dataRoomUrl: text("data_room_url"),
  preview: boolean("preview").notNull().generatedAlwaysAs(sql.raw(PHASE_SQL.preview)), // from phase: shown under "Coming to the desk"
  // After the Bell: a company already listed on an exchange. Desk only, never on any investor-facing surface.
  // A database check keeps such a deal unpublished, closed and out of "coming to the desk"; lib/deal-guard.ts keeps it out of every investor query.
  listed: boolean("listed").notNull().default(false),
  listedInfo: jsonb("listed_info").$type<ListedInfo>(),
  // A debt deal (loan, NCD, CP, structured credit) the desk arranges. Desk only, like a listed deal: a database check keeps
  // it in preparation and lib/deal-guard.ts keeps it out of every investor query.
  debt: boolean("debt").notNull().default(false),
  debtInfo: jsonb("debt_info").$type<DebtInfo>(),
  // An IPO the desk works on for a company that never had a round here. Never on the shelf (a database check keeps it
  // in preparation); it shows only as a public issue, once its price-band prospectus is filed (lib/ipo.ts).
  ipoOnly: boolean("ipo_only").notNull().default(false),
  // A land deal (Land Desk: warehousing and industrial land). Desk only, like a listed or debt deal: a database check keeps
  // it in preparation and lib/deal-guard.ts keeps it out of every investor query. Its detail lives in the land_ tables
  // (lib/land/schema.ts), keyed by landDealId.
  land: boolean("land").notNull().default(false),
  landDealId: uuid("land_deal_id"),
  // The desk's own pipeline (never shown to investors): sourced > diligence > live > interest > docs > escrow > closed. See lib/stages.ts.
  pipelineStage: text("pipeline_stage").notNull().default("sourced"),
  stageAt: timestamp("stage_at", { withTimezone: true }),
  ownerId: integer("owner_id"),                 // the desk member who runs the deal
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("deals_slug_uq").on(t.slug)]);

// One NDA per office per company.
export const ndas = pgTable("ndas", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull().references(() => offices.id),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  userId: integer("user_id").notNull().references(() => users.id),
  signerName: text("signer_name").notNull(),
  signerEmail: text("signer_email"),             // the address the one-time code was sent to
  codeVerified: boolean("code_verified").notNull().default(false),
  version: text("version").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("ndas_office_deal_uq").on(t.officeId, t.dealId)]);

// One-time codes for signing an NDA: emailed to the signer, valid for 10 minutes, stored only as a hash.
export const signCodes = pgTable("sign_codes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  dealId: integer("deal_id").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("sign_codes_user_deal_idx").on(t.userId, t.dealId)]);

export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  title: text("title").notNull(),
  kind: text("kind"),                           // PDF · 48 pp
  status: text("status").notNull().default("available"), // available | requested | on_request
  url: text("url"),                             // link to the file (Drive, Blob ...)
  // who sees it: approved = every approved investor, before any NDA (pitch deck, IM, teaser: shown on the deal's overview);
  // nda = every office that signed this company's NDA; allocation = only offices that requested an allocation in this deal;
  // offices = only the offices listed in officeIds
  audience: text("audience").notNull().default("nda"),
  officeIds: jsonb("office_ids").$type<number[]>().notNull().default([]),
  sort: integer("sort").notNull().default(100),
  proposedBy: text("proposed_by"),              // a promoter suggested it from the founder portal (status "proposed" until the desk accepts)
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const docViews = pgTable("doc_views", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id").notNull().references(() => documents.id),
  userId: integer("user_id").notNull().references(() => users.id),
  officeId: integer("office_id"),
  ip: text("ip"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const questions = pgTable("questions", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  officeId: integer("office_id"),
  userId: integer("user_id"),
  question: text("question").notNull(),
  answer: text("answer"),
  answeredBy: text("answered_by"),              // "Promoter", "Desk", "Mandate holder"
  askedAt: timestamp("asked_at", { withTimezone: true }).notNull().defaultNow(),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  hidden: boolean("hidden").notNull().default(false),
  private: boolean("private").notNull().default(false),   // asked privately: only the asking office sees it and the answer
  draftAnswer: text("draft_answer"),            // the promoter's answer from the founder portal, waiting for the desk
  draftAt: timestamp("draft_at", { withTimezone: true }),
  draftBy: text("draft_by"),                    // who wrote the draft when it was not the promoter, e.g. "Claude (assistant)"
}, (t) => [index("questions_deal_idx").on(t.dealId)]);

export const calls = pgTable("calls", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  officeId: integer("office_id"),
  userId: integer("user_id"),
  kind: text("kind").notNull().default("request"),  // request | session (a group session the desk scheduled)
  title: text("title"),
  slot: text("slot"),
  attendees: text("attendees"),
  questions: text("questions"),
  status: text("status").notNull().default("Requested"), // Requested | Scheduled | Held | Declined
  scheduledFor: text("scheduled_for"),
  summary: text("summary"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const interests = pgTable("interests", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  officeId: integer("office_id").notNull(),
  userId: integer("user_id").notNull(),
  amountCr: numeric("amount_cr").notNull(),
  colead: boolean("colead").notNull().default(false),
  status: text("status").notNull().default("Indicated"), // Indicated | Term sheet | Documents | Allotted | Withdrawn
  note: text("note"),
  shares: integer("shares"),                    // allotted shares
  price: doublePrecision("price"),              // ₹ per share at allotment
  allottedAt: timestamp("allotted_at", { withTimezone: true }),
  closing: jsonb("closing").$type<import("@/lib/closing").Closing>().notNull().default({}), // the dates of each closing step, kept by the desk
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// An update from a company to the offices that hold its shares: drafted by the promoter (founder portal) or the desk,
// shown to holders only once the desk publishes it.
export const dealUpdates = pgTable("deal_updates", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  title: text("title").notNull(),
  period: text("period"),                        // "Q2 FY27", "October 2026"
  body: text("body").notNull(),                  // paragraphs separated by blank lines
  status: text("status").notNull().default("draft"),   // draft | published
  fromPromoter: boolean("from_promoter").notNull().default(false),
  draftedBy: text("drafted_by"),
  publishedBy: text("published_by"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("deal_updates_deal_idx").on(t.dealId, t.status)]);

export const passes = pgTable("passes", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  officeId: integer("office_id").notNull(),
  userId: integer("user_id").notNull(),
  reason: text("reason").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Per office, per deal: alert switches and the office's own checklist.
export const dealPrefs = pgTable("deal_prefs", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull().references(() => deals.id),
  officeId: integer("office_id").notNull(),
  alerts: jsonb("alerts").$type<string[]>().notNull().default([]),
  ticks: jsonb("ticks").$type<string[]>().notNull().default([]),
  saved: boolean("saved").notNull().default(false),
  alertsSet: boolean("alerts_set").notNull().default(false),   // false: the office never chose, so every alert is on
}, (t) => [uniqueIndex("deal_prefs_uq").on(t.officeId, t.dealId)]);

export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull().default("founder"),
  name: text("name"),
  company: text("company"),
  email: text("email"),
  phone: text("phone"),
  data: jsonb("data").$type<Record<string, string>>().default({}),
  status: text("status").notNull().default("New"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const audit = pgTable("audit", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id"),
  userId: integer("user_id"),
  who: text("who"),
  action: text("action").notNull(),
  dealId: integer("deal_id"),
  ip: text("ip"),
  // The structured trail for desk changes: what kind of record, which one, and the fields that changed (before → after).
  entity: text("entity"),                       // deal | office | task | note | file | investor
  entityId: integer("entity_id"),
  detail: jsonb("detail").$type<AuditDetail>(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("audit_office_idx").on(t.officeId), index("audit_deal_idx").on(t.dealId), index("audit_entity_idx").on(t.entity, t.entityId)]);

export type AuditDetail = { changes?: Record<string, [unknown, unknown]>; note?: string; officeId?: number };  // officeId: the office a desk change is about (never audit.officeId)

// ---------------------------------------------------------------- desk workflow (desk only; no investor-facing code reads these)
// Notes the desk keeps on a deal (and optionally about one investor in it).
export const deskNotes = pgTable("desk_notes", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id"),
  officeId: integer("office_id"),
  body: text("body").notNull(),
  userId: integer("user_id"),
  who: text("who"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  editedAt: timestamp("edited_at", { withTimezone: true }),
}, (t) => [index("desk_notes_deal_idx").on(t.dealId), index("desk_notes_office_idx").on(t.officeId)]);

// Internal files on a deal: links the desk keeps for itself. Separate from "documents", which investors see.
export const deskFiles = pgTable("desk_files", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  title: text("title").notNull(),
  url: text("url"),
  kind: text("kind"),
  note: text("note"),
  userId: integer("user_id"),
  who: text("who"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("desk_files_deal_idx").on(t.dealId)]);

// Tasks and reminders, per deal and/or per investor, assigned to a desk member.
export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  notes: text("notes"),
  dealId: integer("deal_id"),
  officeId: integer("office_id"),
  assigneeId: integer("assignee_id"),
  dueOn: text("due_on"),                        // YYYY-MM-DD (IST); the 9 AM run reminds the assignee on and after this day
  status: text("status").notNull().default("open"),   // open | done
  createdById: integer("created_by_id"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  doneAt: timestamp("done_at", { withTimezone: true }),
  doneBy: text("done_by"),
  remindedOn: text("reminded_on"),              // the last day a reminder went out, so the run sends at most one a day
}, (t) => [index("tasks_assignee_idx").on(t.assigneeId, t.status), index("tasks_deal_idx").on(t.dealId), index("tasks_office_idx").on(t.officeId)]);

// Articles by the desk: the home-page strip and /articles. externalUrl marks a piece published elsewhere.
export const articles = pgTable("articles", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  dek: text("dek"),
  body: text("body").notNull().default(""),     // paragraphs separated by blank lines; "## " headings; "- " bullets
  sources: jsonb("sources").$type<{ title: string; url: string }[]>().notNull().default([]),
  externalUrl: text("external_url"),
  image: text("image"),                         // optional cover image URL; a generated cover is used otherwise
  author: text("author").notNull().default("Before the Bell team"),
  published: boolean("published").notNull().default(true),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("articles_slug_uq").on(t.slug)]);

// Messages to offices (and to the desk). One row per recipient office; officeId null + toAdmin = for the desk.
export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id"),
  toAdmin: boolean("to_admin").notNull().default(false),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  broadcastId: integer("broadcast_id"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("notifications_office_idx").on(t.officeId)]);

// Messages the desk sent from the admin, with their audience.
export const broadcasts = pgTable("broadcasts", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  audience: text("audience").notNull(),
  dealId: integer("deal_id"),
  recipients: integer("recipients").notNull().default(0),
  emailed: integer("emailed").notNull().default(0),
  sentBy: text("sent_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Site settings the desk changes from the admin.
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Invitations the desk sends to family offices: the link registers the office already approved.
export const deskInvites = pgTable("desk_invites", {
  id: serial("id").primaryKey(),
  token: text("token").notNull(),
  email: text("email").notNull(),
  name: text("name"),
  officeName: text("office_name"),
  createdBy: text("created_by"),
  usedAt: timestamp("used_at", { withTimezone: true }),
  officeId: integer("office_id"),
  referrerOfficeId: integer("referrer_office_id"),        // an approved office referred this one
  referrerUserId: integer("referrer_user_id"),            // the person there who made the referral (a partner firm's relationship manager)
  investorType: text("investor_type"),                    // "broker": the desk invited this office as a partner firm
  known: boolean("known").notNull().default(false),       // already in touch with the desk: the email says so
  emailedAt: timestamp("emailed_at", { withTimezone: true }), // when the invitation email was accepted for delivery
  followedUpAt: timestamp("followed_up_at", { withTimezone: true }), // the one reminder, sent 3+ days later if still unused
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("desk_invites_token_uq").on(t.token)]);

// A personal link the desk sends for one deal: to an office already on the desk, or to someone new
// (who registers already approved). It opens that deal's NDA.
export const dealLinks = pgTable("deal_links", {
  id: serial("id").primaryKey(),
  token: text("token").notNull(),
  dealId: integer("deal_id").notNull(),
  officeId: integer("office_id"),               // an office already on the desk
  email: text("email"),                         // or someone new
  name: text("name"),
  officeName: text("office_name"),
  createdBy: text("created_by"),
  opens: integer("opens").notNull().default(0),
  openedAt: timestamp("opened_at", { withTimezone: true }),
  registeredAt: timestamp("registered_at", { withTimezone: true }),
  registeredOfficeId: integer("registered_office_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("deal_links_token_uq").on(t.token), index("deal_links_deal_idx").on(t.dealId)]);

// The IPO leg: an office's indication of interest in a company's public issue, taken once the price-band prospectus is
// filed. Not an application or a bid: the office applies through its own broker. One row per office per issue.
export const ipoBids = pgTable("ipo_bids", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  officeId: integer("office_id").notNull(),
  userId: integer("user_id").notNull(),
  category: text("category").notNull(),          // anchor | qib | hni | individual (lib/ipo.ts)
  amountCr: numeric("amount_cr").notNull(),
  status: text("status").notNull().default("Indicated"), // Awaiting client | Indicated | With the lead manager | Applied | Allotted | Withdrawn
  broker: text("broker"),                        // who the office will apply through, if it said
  note: text("note"),                            // the desk's note, shown to the office
  // Entered for the office by a person at its partner firm: status "Awaiting client" until the office confirms it,
  // from the link emailed to it (confirmToken) or its dashboard. Until then it counts nowhere.
  proposedByUserId: integer("proposed_by_user_id"),
  proposedByOfficeId: integer("proposed_by_office_id"),
  confirmToken: text("confirm_token"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("ipo_bids_office_deal_uq").on(t.officeId, t.dealId), index("ipo_bids_deal_idx").on(t.dealId), uniqueIndex("ipo_bids_token_uq").on(t.confirmToken)]);

// What an office holds outside the desk, recorded by the office itself: unlisted shares bought elsewhere (kind
// "unlisted") and listed shares imported from a broker's holdings file (kind "listed", source "import"). Valued at
// the office's own price, never the desk's. Private to the office: no desk screen reads this table.
export const outsideHoldings = pgTable("outside_holdings", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull(),
  userId: integer("user_id"),
  kind: text("kind").notNull().default("unlisted"),    // unlisted | listed
  company: text("company").notNull(),
  symbol: text("symbol"),
  isin: text("isin"),
  shares: doublePrecision("shares"),
  costPerShare: doublePrecision("cost_per_share"),
  boughtOn: text("bought_on"),                          // YYYY-MM-DD
  valuePerShare: doublePrecision("value_per_share"),   // the office's own current value a share
  valuedOn: text("valued_on"),
  via: text("via"),                                     // where it was bought: a platform, a broker, a round
  note: text("note"),
  source: text("source").notNull().default("manual"),  // manual | import
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("outside_holdings_office_idx").on(t.officeId)]);

// Companies an office follows for IPO news. Matched by name against the IPO calendar (lib/ipo-calendar.ts); `told`
// lists the stages the office has been told about, so each is told once.
export const watches = pgTable("watches", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull(),
  userId: integer("user_id"),
  name: text("name").notNull(),
  norm: text("norm").notNull(),
  told: jsonb("told").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("watches_office_norm_uq").on(t.officeId, t.norm)]);

// Companies the sourcing agent found that may suit the desk: pre-IPO equity, a debt need, or both. Desk only.
// status (lib/prospects.ts): new > drafted > emailed > interested > added, or declined / passed at any point.
export const prospects = pgTable("prospects", {
  id: serial("id").primaryKey(),
  company: text("company").notNull(),
  norm: text("norm").notNull(),                 // the name without legal endings, for one row per company
  cin: text("cin"), city: text("city"), sector: text("sector"),
  fy: text("fy"),                               // the year the figures are for, e.g. "FY26"
  revenueCr: doublePrecision("revenue_cr"), patCr: doublePrecision("pat_cr"), growthPct: doublePrecision("growth_pct"),
  rating: text("rating"),                       // e.g. "CRISIL BBB+/Stable (Oct 2026)"
  kind: text("kind").notNull().default("equity"), // equity | debt | both
  why: text("why"),
  signals: jsonb("signals").$type<string[]>().notNull().default([]),
  sources: jsonb("sources").$type<{ title: string; url: string }[]>().notNull().default([]),
  status: text("status").notNull().default("new"),
  assigneeId: integer("assignee_id"),
  notes: text("notes"),
  dealId: integer("deal_id"),
  foundBy: text("found_by"),
  // Outreach: the first email goes from the desk mailbox, drafted by the assistant and sent by a person.
  contactName: text("contact_name"), contactRole: text("contact_role"), contactEmail: text("contact_email"), website: text("website"),
  emailSubject: text("email_subject"),          // the subject of the outreach draft, to find its thread in the desk mailbox
  emailBody: text("email_body"),                // the outreach email as plain text; the desk reviews it, approves it, and the site sends it
  sends: integer("sends").notNull().default(0), // how many emails have gone to this company (first email, then one follow-up)
  approvedBy: text("approved_by"),              // who approved the email now waiting to send
  draftedAt: timestamp("drafted_at", { withTimezone: true }), emailedAt: timestamp("emailed_at", { withTimezone: true }),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  taskId: integer("task_id"),                   // the call task made for the banker once the company shows interest
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("prospects_norm_uq").on(t.norm), index("prospects_status_idx").on(t.status)]);

// The sourcing pool: companies loaded from a data export (uploaded by the desk, never in the repository) that fit the
// desk's filters. The assistant takes the highest-scored ones each morning, checks them, and moves the good ones to
// prospects. Desk only.
export const sourcingPool = pgTable("sourcing_pool", {
  id: serial("id").primaryKey(),
  company: text("company").notNull(), norm: text("norm").notNull(),
  legalName: text("legal_name"), cin: text("cin"), website: text("website"), city: text("city"), state: text("state"), sector: text("sector"), overview: text("overview"),
  founded: integer("founded"), fy: text("fy"), revenueCr: real("revenue_cr"), patCr: real("pat_cr"), ebitdaCr: real("ebitda_cr"),
  stage: text("stage"), investors: text("investors"), people: text("people"),
  contactName: text("contact_name"), contactRole: text("contact_role"), contactEmail: text("contact_email"), companyEmail: text("company_email"), phone: text("phone"), linkedin: text("linkedin"),
  publicLtd: boolean("public_ltd").notNull().default(false), partOf: text("part_of"),
  score: real("score").notNull().default(0), source: text("source"),
  pickedAt: timestamp("picked_at", { withTimezone: true }), outcome: text("outcome"),   // outcome: "prospect" or "skipped: <why>"
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("sourcing_pool_norm_uq").on(t.norm), index("sourcing_pool_next_idx").on(t.pickedAt, t.score)]);

// What the desk asks of a partner firm (an office of type "broker") for one issue: how many clients to introduce and how
// much to bring. leg: pre_ipo (the round on the desk) | ipo (the public issue that follows). Shown to that firm only.
export const partnerTargets = pgTable("partner_targets", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull(),
  dealId: integer("deal_id").notNull(),
  leg: text("leg").notNull().default("pre_ipo"),
  intros: integer("intros"),
  amountCr: doublePrecision("amount_cr"),
  note: text("note"),
  setBy: text("set_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("partner_targets_uq").on(t.officeId, t.dealId, t.leg)]);

// Self-serve password reset links (stored hashed, valid for a short time, used once).
export const passwordResets = pgTable("password_resets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("password_resets_token_uq").on(t.tokenHash)]);

// Attempts per key (action + IP or email) for rate limiting.
export const rateHits = pgTable("rate_hits", {
  id: serial("id").primaryKey(),
  key: text("key").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("rate_hits_key_at_idx").on(t.key, t.at)]);

// Public deal-overview views, for the desk's per-deal funnel (no personal data for visitors who are not signed in).
export const dealViews = pgTable("deal_views", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  officeId: integer("office_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("deal_views_deal_at_idx").on(t.dealId, t.at)]);

// Onboarding email series: one row per person per step, sent by the daily 9 AM IST run.
export const emailQueue = pgTable("email_queue", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  officeId: integer("office_id"),
  step: text("step").notNull(),
  sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("pending"),   // pending | sent | skipped
  reason: text("reason"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("email_queue_user_step_uq").on(t.userId, t.step), index("email_queue_due_idx").on(t.status, t.sendAt)]);

// The AI analyst: one conversation per person, in a deal room or on the dashboard. Kept on the office's record; the desk can read it.
export const aiChats = pgTable("ai_chats", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id"),
  userId: integer("user_id").notNull(),
  dealId: integer("deal_id"),                   // null: asked from the dashboard, across the office's rooms
  title: text("title").notNull(),
  messages: jsonb("messages").$type<{ role: "user" | "assistant"; text: string; cites?: { url?: string; title: string; kind: "web" | "room" }[]; at: string }[]>().notNull().default([]),
  searches: integer("searches").notNull().default(0),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("ai_chats_user_idx").on(t.userId, t.dealId)]);

// One row per analyst answer: what it cost, so the desk can hold the analyst to a monthly budget.
export const aiUsage = pgTable("ai_usage", {
  id: serial("id").primaryKey(),
  chatId: integer("chat_id"),
  userId: integer("user_id").notNull(),
  officeId: integer("office_id"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  searches: integer("searches").notNull().default(0),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("ai_usage_at_idx").on(t.at)]);

// Support tickets: an office raises one from its dashboard; the desk answers in the same thread.
export const tickets = pgTable("tickets", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id"),
  userId: integer("user_id").notNull(),          // who raised it
  dealId: integer("deal_id"),                    // when it is about one company
  category: text("category").notNull(),
  subject: text("subject").notNull(),
  status: text("status").notNull().default("open"),   // open (with the desk) | answered (with the office) | resolved | closed
  rating: integer("rating"),                     // 1–5, given by the office once resolved
  ratingNote: text("rating_note"),
  firstReplyAt: timestamp("first_reply_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("tickets_office_idx").on(t.officeId), index("tickets_status_idx").on(t.status)]);

export const ticketMessages = pgTable("ticket_messages", {
  id: serial("id").primaryKey(),
  ticketId: integer("ticket_id").notNull().references(() => tickets.id),
  from: text("from_side").notNull(),             // office | desk | system
  userId: integer("user_id"),
  who: text("who"),                              // name shown on the message
  body: text("body").notNull(),
  internal: boolean("internal").notNull().default(false),   // desk-only note, never shown to the office
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("ticket_messages_ticket_idx").on(t.ticketId)]);

// ---------------------------------------------------------------- marketing
// Funnel events: one row per step a visitor or office takes (register_started, register_completed, office_approved,
// nda_signed, room_opened, question_asked, allocation_requested, call_requested, subscribed, referral_visit).
export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  officeId: integer("office_id"),
  userId: integer("user_id"),
  dealId: integer("deal_id"),
  source: jsonb("source").$type<Source>(),
  meta: jsonb("meta").$type<Record<string, string | number | boolean>>(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("events_kind_at_idx").on(t.kind, t.at)]);

// Every email sent through Resend, with its delivery status (delivered, opened, clicked, bounced) fetched afterwards.
export const emailLog = pgTable("email_log", {
  id: serial("id").primaryKey(),
  resendId: text("resend_id"),
  kind: text("kind").notNull().default("transactional"),   // onboarding | digest | notify | nda | subscribe | transactional
  step: text("step"),                                      // onboarding step key, digest week, ...
  userId: integer("user_id"),
  officeId: integer("office_id"),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  lastEvent: text("last_event"),
  lastEventAt: timestamp("last_event_at", { withTimezone: true }),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
}, (t) => [index("email_log_sent_idx").on(t.sentAt), index("email_log_kind_step_idx").on(t.kind, t.step)]);

// People who asked for the articles by email (the weekly digest), without registering an office.
export const subscribers = pgTable("subscribers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name"),
  token: text("token").notNull(),
  source: jsonb("source").$type<Source>(),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("subscribers_email_uq").on(t.email), uniqueIndex("subscribers_token_uq").on(t.token)]);

// Phones running the Before the Bell app: a push token for notifications and, once the person turns on
// Face ID or fingerprint sign-in, a device secret (kept in the phone's keychain; only its hash is stored here).
export const appDevices = pgTable("app_devices", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  platform: text("platform").notNull(),               // ios | android
  pushToken: text("push_token"),
  secretHash: text("secret_hash"),
  sessionVersion: integer("session_version"),          // signing out everywhere ends biometric sign-in too
  name: text("name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("app_devices_push_uq").on(t.pushToken), index("app_devices_user_idx").on(t.userId)]);

// ---------------------------------------------------------------- transfer readiness (an office and the desk only)
// What a share transfer needs from the buying office: demat details and copies of its client master list (CML),
// a cancelled cheque and, for a company, LLP or trust, the authority to invest. Kept once per office, used for every deal.
// Only the office's own people and the desk can read these; the files never reach any other office or the promoter.
export const transferKyc = pgTable("transfer_kyc", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull(),
  holderName: text("holder_name"),              // first holder, as on the demat account
  depository: text("depository"),               // NSDL | CDSL
  dpName: text("dp_name"),                      // the broker or bank that holds the demat
  dpId: text("dp_id"),                          // NSDL "IN301234"; CDSL the first 8 digits of the BO ID
  clientId: text("client_id"),                  // 8 digits (CDSL: the last 8 of the BO ID)
  bankName: text("bank_name"),
  ifsc: text("ifsc"),
  accountLast4: text("account_last4"),          // only the last four digits; the cheque copy carries the rest
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  updatedBy: text("updated_by"),
}, (t) => [uniqueIndex("transfer_kyc_office_uq").on(t.officeId)]);

export const kycFiles = pgTable("kyc_files", {
  id: serial("id").primaryKey(),
  officeId: integer("office_id").notNull(),
  kind: text("kind").notNull(),                 // cml | cheque | authority
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: text("data").notNull(),                 // base64; at most 4 MB a file
  userId: integer("user_id"),
  status: text("status").notNull().default("received"), // received | accepted | redo (set by the desk)
  deskNote: text("desk_note"),                  // why it needs redoing; shown to the office
  checkedBy: text("checked_by"),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  replacedAt: timestamp("replaced_at", { withTimezone: true }), // a newer file of the same kind took its place
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("kyc_files_office_idx").on(t.officeId)]);

// Card pictures uploaded from the deal admin page. Stored here (base64) and served from /api/deal-art/[id];
// deals.art then holds an <img> pointing at it instead of a built-in illustration.
export const dealImages = pgTable("deal_images", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  mime: text("mime").notNull(),
  data: text("data").notNull(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("deal_images_deal_idx").on(t.dealId)]);

// Who is interested in a deal, as the desk hears it: on the phone, on WhatsApp, by email or in a meeting, as well as on the
// portal. Desk only. One row per person or firm per deal; officeId links it to a registered investor when there is one.
export const dealInterest = pgTable("deal_interest", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  name: text("name").notNull(),                 // the person or firm, as the desk calls them
  firm: text("firm"),
  contact: text("contact"),                     // phone or email, optional
  channel: text("channel"),                     // phone | whatsapp | email | meeting | portal | other
  status: text("status").notNull().default("pitched"),   // pitched | interested | meeting | soft | committed | passed
  amountCr: doublePrecision("amount_cr"),
  note: text("note"),
  officeId: integer("office_id"),
  lastOn: text("last_on"),                      // YYYY-MM-DD (IST) of the last contact
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("deal_interest_deal_idx").on(t.dealId)]);

// ---------------------------------------------------------------- research and diligence per deal (desk only)
// One row per run: an AI competitive report, a list of prospective investors found on the web, or an AI first pass over the
// diligence checklist. kind "dd" with status "sheet" is the desk's own checklist (one per deal, edited by hand).
export const dealResearch = pgTable("deal_research", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  kind: text("kind").notNull(),                 // competitive | investors | dd_ai | dd
  status: text("status").notNull(),             // running | done | failed | sheet
  data: jsonb("data").$type<Record<string, unknown>>(),
  error: text("error"),
  userId: integer("user_id"),
  who: text("who"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("deal_research_deal_idx").on(t.dealId, t.kind)]);

// ---------------------------------------------------------------- investor outreach per deal (desk approves every email)
// The assistant drafts a first email for each investor at "To pitch" on a deal, plus two follow-ups. Nothing goes out until
// someone on the desk approves it. The first email goes on approval (in sending hours; otherwise at 9 AM). Each follow-up
// waits as "planned" until its day (3 and 7 working days after the first email), then becomes a draft to approve, and is
// dropped if the investor has replied (their status on the deal moved past Pitched).
export const outreach = pgTable("outreach", {
  id: serial("id").primaryKey(),
  dealId: integer("deal_id").notNull(),
  interestId: integer("interest_id").notNull(),  // the deal_interest row (the investor on this deal)
  officeId: integer("office_id"),
  toName: text("to_name").notNull(),
  toEmail: text("to_email"),
  step: integer("step").notNull(),               // 1 first email, 2 first follow-up, 3 last follow-up
  subject: text("subject").notNull(),
  body: text("body").notNull(),                  // plain text; the sign-off is added when sent
  status: text("status").notNull(),              // planned | draft | approved | sent | skipped
  dueOn: text("due_on"),                         // YYYY-MM-DD (IST) a follow-up becomes a draft
  approvedBy: text("approved_by"), approverId: integer("approver_id"),
  skipReason: text("skip_reason"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("outreach_deal_idx").on(t.dealId), index("outreach_status_idx").on(t.status, t.dueOn), uniqueIndex("outreach_interest_step_uq").on(t.interestId, t.step)]);

// ---------------------------------------------------------------- portfolio companies (desk only, super admins see holdings)
// Companies the group holds a stake in. The point is the value we add to them: each company carries a list of actions
// (introductions, capital, clients, coverage, hiring) that move from identified → following up → executing → done.
// `dealMatch` ties the company to its deals on the desk by name (e.g. "Vascon Engineers" picks up the QIP and the block).
export const portfolioCompanies = pgTable("portfolio_companies", {
  id: serial("id").primaryKey(),
  company: text("company").notNull(),
  holdingPct: doublePrecision("holding_pct"),
  dealMatch: text("deal_match"),
  contact: text("contact"),                      // who we deal with at the company
  ownerId: integer("owner_id"),                  // the desk member who looks after the relationship
  note: text("note"),
  status: text("status").notNull().default("active"),   // active | exited
  sort: integer("sort").notNull().default(100),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("portfolio_companies_company_uq").on(t.company)]);

export const portfolioActions = pgTable("portfolio_actions", {
  id: serial("id").primaryKey(),
  portfolioId: integer("portfolio_id").notNull(),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("other"),        // see PORTFOLIO_KINDS in lib/portfolio.ts
  stage: text("stage").notNull().default("identified"), // identified | following | executing | done | dropped
  ownerId: integer("owner_id"),
  nextStep: text("next_step"),
  dueOn: text("due_on"),                                 // YYYY-MM-DD (IST); the 9 AM run reminds the owner from this day
  outcome: text("outcome"),                              // what it achieved, when done (or why dropped)
  note: text("note"),
  createdBy: text("created_by"),
  remindedOn: text("reminded_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  doneAt: timestamp("done_at", { withTimezone: true }),
}, (t) => [index("portfolio_actions_company_idx").on(t.portfolioId, t.stage), index("portfolio_actions_owner_idx").on(t.ownerId, t.dueOn)]);
