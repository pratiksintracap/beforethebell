import "server-only";
import path from "node:path";
import { DB_TARGET } from "@/lib/db-target";

// Moving the database to another region (December 2026: US East to Singapore), driven through the assistant relay.
// The database the site runs on today is only ever READ here (its session is read-only). Everything is written to the
// other database, reached through the SG_* variables that Vercel adds when that database is connected to the project.
// Nothing here runs unless a dbmove_* action is sent, and copying is refused once the site itself runs on the new one.
//
//   dbmove_status   what is connected, and how far the move has got
//   dbmove_prepare  builds the empty tables on the new database from this build's migrations
//   dbmove_copy     copies the rows table by table (resumable; { fresh: true } starts again from empty)
//   dbmove_finish   sets the id counters and puts the links between tables (foreign keys) back
//   dbmove_verify   compares every table's row count and a checksum of every row, and each table's structure

type Row = Record<string, unknown>;
type Pg = { query: (q: string | { text: string; values?: unknown[]; rowMode?: "array" }, v?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }>; end: () => Promise<void> }; // eslint-disable-line @typescript-eslint/no-explicit-any

const first = (...k: string[]) => { for (const x of k) { const v = process.env[x]; if (v) return v; } return ""; };
const fromUrl = () => first("DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "POSTGRES_URL");
const toUrl = () => first("SG_DATABASE_URL_UNPOOLED", "SG_POSTGRES_URL_NON_POOLING", "SG_DATABASE_URL", "SG_POSTGRES_URL");
const host = (u: string) => { try { return new URL(u).host; } catch { return ""; } };
const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
const LOCK = 7262003;

async function open(url: string, readOnly: boolean): Promise<Pg> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Client } = require("pg") as typeof import("pg");
  const c = new Client({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false } });
  await c.connect();
  // The same text form for dates and numbers on both sides, so rows compare byte for byte.
  await c.query("set time zone 'UTC'"); await c.query("set datestyle = 'ISO, MDY'"); await c.query("set extra_float_digits = 1"); await c.query("set bytea_output = 'hex'");
  if (readOnly) await c.query("set default_transaction_read_only = on");
  return c as unknown as Pg;
}

function ends() {
  const from = fromUrl(), to = toUrl();
  if (!from || !to) throw new Error("Both databases must be connected to the project.");
  if (host(from) === host(to)) throw new Error("The two connections point at the same database.");
  return { from, to };
}

const tablesOf = async (c: Pg) => (await c.query("select tablename from pg_tables where schemaname = 'public' and tablename not like '\\_dbmove\\_%' order by tablename")).rows.map((r) => r.tablename as string);
const colsOf = async (c: Pg, t: string) => (await c.query(
  `select a.attname as name, format_type(a.atttypid, a.atttypmod) as typ, a.attgenerated as gen, a.attidentity as ident
     from pg_attribute a where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`, [`public.${q(t)}`])).rows as { name: string; typ: string; gen: string; ident: string }[];
const fksOf = async (c: Pg) => (await c.query(
  `select c.conrelid::regclass::text as tbl, c.conname, pg_get_constraintdef(c.oid) as def
     from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace order by 1, 2`)).rows as { tbl: string; conname: string; def: string }[];

async function status() {
  const from = fromUrl(), to = toUrl();
  const out: Row = { live: DB_TARGET, connected: { current: !!from, singapore: !!to, currentDirect: !!first("DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING"), singaporeDirect: !!first("SG_DATABASE_URL_UNPOOLED", "SG_POSTGRES_URL_NON_POOLING"), distinct: !!from && !!to && host(from) !== host(to) },
    functionRegion: process.env.VERCEL_REGION || "" };
  const look = async (url: string) => {
    const c = await open(url, true);
    try {
      const [v] = (await c.query("select current_setting('server_version') as v, pg_size_pretty(pg_database_size(current_database())) as size")).rows;
      const t = await tablesOf(c);
      const mig = await c.query("select count(*)::int as n from drizzle.__drizzle_migrations").then((r) => r.rows[0].n as number).catch(() => null);
      const helper = await c.query("select (select count(*)::int from public._dbmove_fk) as fk, (select count(*)::int from public._dbmove_done) as done").then((r) => r.rows[0]).catch(() => null);
      return { postgres: v.v, size: v.size, tables: t.length, migrations: mig, foreignKeys: (await fksOf(c)).length, ...(helper ? { fkHeld: helper.fk, tablesCopied: helper.done } : {}) };
    } finally { await c.end(); }
  };
  if (from) out.current = await look(from).catch((e) => ({ error: String(e.message || e).slice(0, 200) }));
  if (to) out.singapore = await look(to).catch((e) => ({ error: String(e.message || e).slice(0, 200) }));
  return out;
}

/** The empty tables, built exactly as the site builds them: this build's migrations, recorded the way drizzle records them. */
async function prepare() {
  const { to } = ends();
  if (DB_TARGET !== "us") return { error: "The site already runs on the new database." };
  const { readMigrationFiles } = await import("drizzle-orm/migrator");
  const files = readMigrationFiles({ migrationsFolder: path.join(process.cwd(), "drizzle") });
  const c = await open(to, false);
  try {
    if ((await tablesOf(c)).length) return { ok: true, already: true, tables: (await tablesOf(c)).length };
    await c.query("begin");
    await c.query('create schema if not exists "drizzle"');
    await c.query('create table if not exists "drizzle"."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)');
    for (const m of files) {
      await c.query(m.sql.join("\n")); // one round trip per migration: the other side of the world is far away
      await c.query('insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values ($1, $2)', [m.hash, m.folderMillis]);
    }
    await c.query("commit");
    return { ok: true, migrations: files.length, tables: (await tablesOf(c)).length, foreignKeys: (await fksOf(c)).length };
  } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { await c.end(); }
}

async function copy(b: Row) {
  const { from, to } = ends();
  if (DB_TARGET !== "us") return { error: "The site already runs on the new database: nothing is copied over it." };
  const t0 = Date.now(), budget = Math.min(240, Math.max(20, Number(b.budgetSec) || 150)) * 1000;
  const src = await open(from, true), dst = await open(to, false);
  try {
    if (!(await dst.query("select pg_try_advisory_lock($1) as ok", [LOCK])).rows[0].ok) return { busy: true };
    const sT = await tablesOf(src), dT = await tablesOf(dst);
    const both = sT.filter((t) => dT.includes(t)), leftBehind = sT.filter((t) => !dT.includes(t)), extra = dT.filter((t) => !sT.includes(t));
    if (!both.length) return { error: "The new database has no tables yet: run dbmove_prepare first." };
    await dst.query("create table if not exists public._dbmove_fk (tbl text not null, conname text not null, def text not null, primary key (tbl, conname))");
    await dst.query("create table if not exists public._dbmove_done (tbl text primary key, n bigint not null, at timestamptz not null default now())");
    // The links between tables come off while rows load (so the order of loading does not matter) and go back in dbmove_finish.
    const live = await fksOf(dst);
    if (live.length) {
      await dst.query("begin");
      for (const f of live) await dst.query("insert into public._dbmove_fk (tbl, conname, def) values ($1, $2, $3) on conflict do nothing", [f.tbl, f.conname, f.def]);
      for (const f of live) await dst.query(`alter table ${f.tbl} drop constraint ${q(f.conname)}`);
      await dst.query("commit");
    }
    if (b.fresh) { await dst.query(`truncate ${both.map((t) => `public.${q(t)}`).join(", ")}`); await dst.query("delete from public._dbmove_done"); }
    const done = new Set((await dst.query("select tbl from public._dbmove_done")).rows.map((r) => r.tbl as string));
    // One unchanging view of the current database for this whole call.
    await src.query("begin transaction isolation level repeatable read read only");
    const sizes = new Map((await src.query("select c.relname as t, pg_table_size(c.oid)::bigint as sz from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'")).rows.map((r) => [r.t as string, Number(r.sz)]));
    const todo = both.filter((t) => !done.has(t)).sort((a, z) => (sizes.get(a) ?? 0) - (sizes.get(z) ?? 0));
    const copied: { t: string; n: number }[] = [], problems: { t: string; why: string }[] = [];
    for (const t of todo) {
      if (Date.now() - t0 > budget) break;
      const sc = (await colsOf(src, t)).filter((c) => !c.gen), dc = (await colsOf(dst, t)).filter((c) => !c.gen);
      const want = new Map(dc.map((c) => [c.name, c]));
      if (sc.length !== dc.length || sc.some((c) => want.get(c.name)?.typ !== c.typ)) { problems.push({ t, why: "The columns differ between the two databases." }); continue; }
      const names = sc.map((c) => q(c.name)).join(", ");
      const total = Number((await src.query(`select count(*)::bigint as n from public.${q(t)}`)).rows[0].n);
      // Rows are read as text and cast back to each column's own type: nothing is rounded or reinterpreted on the way.
      const per = Math.max(1, Math.min(2000, Math.floor(30000 / sc.length), Math.floor(1_500_000 / Math.max(1, (2 * (sizes.get(t) ?? 0)) / Math.max(1, total)))));
      const head = `insert into public.${q(t)} (${names})${sc.some((c) => c.ident === "a") ? " overriding system value" : ""} values `;
      const tuple = (i: number) => `(${sc.map((c, k) => `$${i * sc.length + k + 1}::${c.typ}`).join(", ")})`;
      await dst.query("begin");
      try {
        await dst.query(`truncate public.${q(t)}`);
        await src.query(`declare mv no scroll cursor for select ${sc.map((c) => `${q(c.name)}::text`).join(", ")} from public.${q(t)}`);
        let n = 0;
        for (;;) {
          const rows = (await src.query({ text: `fetch ${per} from mv`, rowMode: "array" })).rows as unknown[][];
          if (!rows.length) break;
          await dst.query(head + rows.map((_, i) => tuple(i)).join(", "), rows.flat());
          n += rows.length;
        }
        await src.query("close mv");
        if (n !== total) throw new Error(`Read ${n} of ${total} rows.`);
        await dst.query("insert into public._dbmove_done (tbl, n) values ($1, $2) on conflict (tbl) do update set n = excluded.n, at = now()", [t, n]);
        await dst.query("commit");
        copied.push({ t, n });
      } catch (e) {
        await dst.query("rollback").catch(() => {}); await src.query("close mv").catch(() => {});
        problems.push({ t, why: String((e as Error).message || e).slice(0, 240) });
        // A failed statement ends the read-only view on the current database: start a new one for the remaining tables.
        await src.query("rollback").catch(() => {}); await src.query("begin transaction isolation level repeatable read read only");
      }
    }
    await src.query("commit").catch(() => {});
    const left = both.length - (await dst.query("select count(*)::int as n from public._dbmove_done")).rows[0].n;
    return { ok: !problems.length, copiedNow: copied.length, rowsNow: copied.reduce((a, x) => a + x.n, 0), tablesLeft: left, problems, leftBehind, extra, seconds: Math.round((Date.now() - t0) / 1000) };
  } finally { await src.end().catch(() => {}); await dst.end().catch(() => {}); }
}

async function finish() {
  const { from, to } = ends();
  if (DB_TARGET !== "us") return { error: "The site already runs on the new database." };
  const src = await open(from, true), dst = await open(to, false);
  try {
    const both = await tablesOf(src), have = await tablesOf(dst);
    const done = await dst.query("select count(*)::int as n from public._dbmove_done").then((r) => r.rows[0].n as number).catch(() => 0);
    const expect = both.filter((t) => have.includes(t)).length;
    if (done < expect) return { error: `Only ${done} of ${expect} tables are copied: run dbmove_copy again first.` };
    // Id counters carry on from where the current database's stand.
    const seqs = (await src.query("select c.relname as s from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' order by 1")).rows.map((r) => r.s as string);
    const mine = new Set((await dst.query("select c.relname as s from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'")).rows.map((r) => r.s as string));
    let set = 0;
    for (const s of seqs) {
      if (!mine.has(s)) continue;
      const [v] = (await src.query(`select last_value::text as v, is_called as c from public.${q(s)}`)).rows;
      await dst.query("select setval($1::regclass, $2::bigint, $3::boolean)", [`public.${q(s)}`, v.v, v.c]); set++;
    }
    const held = (await dst.query("select tbl, conname, def from public._dbmove_fk order by 1, 2")).rows as { tbl: string; conname: string; def: string }[];
    const now = new Set((await fksOf(dst)).map((f) => `${f.tbl}|${f.conname}`));
    const failed: { fk: string; why: string }[] = [];
    for (const f of held) {
      if (now.has(`${f.tbl}|${f.conname}`)) continue;
      try { await dst.query(`alter table ${f.tbl} add constraint ${q(f.conname)} ${f.def}`); } catch (e) { failed.push({ fk: `${f.tbl}.${f.conname}`, why: String((e as Error).message || e).slice(0, 200) }); }
    }
    const after = await fksOf(dst), want = (await fksOf(src)).filter((f) => have.includes(f.tbl.replace(/^public\./, "").replace(/^"|"$/g, "")));
    const key = (f: { tbl: string; conname: string; def: string }) => `${f.tbl}|${f.conname}|${f.def}`;
    const a = new Set(after.map(key)), missing = want.filter((f) => !a.has(key(f))).map((f) => `${f.tbl}.${f.conname}`);
    if (!failed.length && !missing.length) { await dst.query("drop table public._dbmove_fk"); await dst.query("drop table public._dbmove_done"); }
    return { ok: !failed.length && !missing.length, countersSet: set, foreignKeys: after.length, expected: want.length, failed, missing };
  } finally { await src.end().catch(() => {}); await dst.end().catch(() => {}); }
}

const SHAPE = (t: string) => ({
  text: `select md5(coalesce((select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ' ' || a.attidentity::text || a.attgenerated::text, E'\\n' order by a.attname)
            from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped), '')
        || E'\\n--\\n' || coalesce((select string_agg(c.conname || ' ' || pg_get_constraintdef(c.oid), E'\\n' order by c.conname) from pg_constraint c where c.conrelid = $1::regclass and c.contype in ('p', 'u', 'f', 'c', 'x')), '')
        || E'\\n--\\n' || coalesce((select string_agg(i.indexdef, E'\\n' order by i.indexname) from pg_indexes i where i.schemaname = 'public' and i.tablename = $2), '')) as shape`,
  values: [`public.${q(t)}`, t],
});

async function verify(b: Row) {
  const { from, to } = ends();
  const t0 = Date.now(), budget = Math.min(240, Math.max(20, Number(b.budgetSec) || 150)) * 1000;
  const src = await open(from, true), dst = await open(to, true);
  try {
    const sT = await tablesOf(src), dT = await tablesOf(dst);
    const only = Array.isArray(b.tables) ? (b.tables as unknown[]).map(String) : null, skip = new Set(Array.isArray(b.skip) ? (b.skip as unknown[]).map(String) : []);
    const list = sT.filter((t) => dT.includes(t) && (!only || only.includes(t)) && !skip.has(t));
    const same: string[] = [], differ: Row[] = [], current: Record<string, string> = {};
    let rows = 0;
    for (const t of list) {
      if (Date.now() - t0 > budget) break;
      const cols = (await colsOf(src, t)).map((c) => c.name).sort().map(q).join(", ");
      const sum = `select count(*)::text as n, coalesce(md5(string_agg(h, '' order by h)), '') as sum from (select md5(row(${cols})::text) as h from public.${q(t)}) s`;
      const [a, z, sa, sz] = await Promise.all([src.query(sum), dst.query(sum).catch((e) => ({ rows: [{ n: "?", sum: String(e.message).slice(0, 80) }] })), src.query(SHAPE(t)), dst.query(SHAPE(t))]);
      const A = a.rows[0], Z = z.rows[0];
      current[t] = `${A.n}:${String(A.sum).slice(0, 12)}`; rows += Number(A.n) || 0;
      if (A.n === Z.n && A.sum === Z.sum && sa.rows[0].shape === sz.rows[0].shape) same.push(t);
      else differ.push({ t, rows: [A.n, Z.n], data: A.sum === Z.sum, shape: sa.rows[0].shape === sz.rows[0].shape });
    }
    const checked = same.length + differ.length;
    return { ok: !differ.length && checked === list.length, checked, of: list.length, same: same.length, rows, differ, notChecked: list.slice(checked), leftBehind: sT.filter((t) => !dT.includes(t)), current, seconds: Math.round((Date.now() - t0) / 1000) };
  } finally { await src.end().catch(() => {}); await dst.end().catch(() => {}); }
}

/** How one table's structure reads on each side, for a table dbmove_verify says differs. */
async function shape(b: Row) {
  const { from, to } = ends();
  const t = String(b.table ?? "");
  const src = await open(from, true), dst = await open(to, true);
  try {
    const one = async (c: Pg) => ({
      columns: (await c.query(`select a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') as l from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attname`, [`public.${q(t)}`])).rows.map((r) => r.l as string),
      constraints: (await c.query("select c.conname || ' ' || pg_get_constraintdef(c.oid) as l from pg_constraint c where c.conrelid = $1::regclass and c.contype in ('p', 'u', 'f', 'c', 'x') order by c.conname", [`public.${q(t)}`])).rows.map((r) => r.l as string),
      indexes: (await c.query("select indexdef as l from pg_indexes where schemaname = 'public' and tablename = $1 order by indexname", [t])).rows.map((r) => r.l as string),
    });
    const a = await one(src), z = await one(dst);
    const diff = (x: string[], y: string[]) => ({ onlyCurrent: x.filter((l) => !y.includes(l)), onlySingapore: y.filter((l) => !x.includes(l)) });
    return { table: t, columns: diff(a.columns, z.columns), constraints: diff(a.constraints, z.constraints), indexes: diff(a.indexes, z.indexes) };
  } finally { await src.end().catch(() => {}); await dst.end().catch(() => {}); }
}

export async function moveAction(b: Row): Promise<Row> {
  if (process.env.NODE_ENV === "test") return { error: "Not available in tests." };
  try {
    if (b.action === "dbmove_status") return await status();
    if (b.action === "dbmove_prepare") return await prepare();
    if (b.action === "dbmove_copy") return await copy(b);
    if (b.action === "dbmove_finish") return await finish();
    if (b.action === "dbmove_verify") return await verify(b);
    if (b.action === "dbmove_shape") return await shape(b);
    return { error: "Unknown dbmove action." };
  } catch (e) {
    // Connection strings never appear in an error: only the message, with anything address-like removed.
    return { error: String((e as Error).message || e).replace(/postgres(ql)?:\/\/\S+/gi, "[address]").slice(0, 400) };
  }
}
