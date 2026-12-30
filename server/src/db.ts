import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export let query: Q;
export let tx: <T>(fn: (q: Q) => Promise<T>) => Promise<T>;

const SCHEMA = `
create table if not exists companies(id serial primary key, name text not null);
create table if not exists users(
  id serial primary key, company_id int not null references companies(id),
  name text not null, email text not null unique, password_hash text not null,
  role text not null check(role in ('owner','staff')), active boolean not null default true);
create table if not exists batches(
  id serial primary key, company_id int not null references companies(id),
  user_id int not null references users(id), filename text not null,
  row_count int not null, created_at timestamptz not null default now());
create table if not exists trips(
  id serial primary key, company_id int not null references companies(id),
  batch_id int not null references batches(id) on delete cascade,
  lr_no text not null, loading_date date not null, vehicle_no text not null,
  party text not null, origin text not null, destination text not null,
  vehicle_type text not null default '', transporter text not null default '',
  freight numeric(14,2) not null, total_freight numeric(14,2) not null, gst numeric(14,2) not null,
  hire numeric(14,2) not null, total_hire numeric(14,2) not null, tds numeric(14,2) not null,
  munsiana numeric(14,2) not null, advance numeric(14,2) not null, balance numeric(14,2) not null,
  unique(company_id, lr_no));
alter table trips add column if not exists product text not null default '';
create index if not exists trips_company_date on trips(company_id, loading_date);
create table if not exists trucks(
  company_id int not null references companies(id), vehicle_no text not null,
  vehicle_type text not null default '', driver text not null default '', phone text not null default '',
  status text not null check(status in ('free','trip','repair','check')),
  place text not null default '', product text not null default '', free_on date, status_on date not null,
  updated_by int references users(id), updated_at timestamptz not null default now(),
  primary key(company_id, vehicle_no));
alter table trucks add column if not exists own boolean not null default false;
create table if not exists expenses(
  id serial primary key, company_id int not null references companies(id), user_id int not null references users(id),
  spent_on date not null, kind text not null check(kind in ('diesel','toll','driver','repair','other')),
  vehicle_no text not null default '', amount numeric(14,2) not null check(amount>0), note text not null default '',
  created_at timestamptz not null default now());
create index if not exists expenses_company_date on expenses(company_id, spent_on);`;

export async function initDb(url = process.env.DATABASE_URL, dir = process.env.DATA_DIR ?? "./data") {
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    await pool.query(SCHEMA);
    query = async (s, p) => (await pool.query(s, p as any[])).rows;
    tx = async (fn) => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const out = await fn(async (s, p) => (await c.query(s, p as any[])).rows);
        await c.query("commit");
        return out;
      } catch (e) { await c.query("rollback"); throw e; }
      finally { c.release(); }
    };
  } else {
    // No DATABASE_URL: embedded Postgres, so the app runs with no setup.
    const db = new PGlite(dir === "memory" ? undefined : dir);
    await db.exec(SCHEMA);
    query = async (s, p) => (await db.query(s, p as any[])).rows as any[];
    tx = (fn) => db.transaction((t) => fn(async (s, p) => (await t.query(s, p as any[])).rows as any[])) as any;
  }
}
