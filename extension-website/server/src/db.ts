import { SQL } from "bun";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}`);
  return v;
}

/** Our own database (users' passwords, calendars, sync state). */
export const db = new SQL(need("DATABASE_URL"));
/** OpenProject's database. Only ever read from. */
export const op = new SQL(need("OPENPROJECT_DATABASE_URL"));

/** Creates the app database if it doesn't exist (connects to the "postgres" maintenance DB first). */
export async function ensureDatabase() {
  const url = new URL(need("DATABASE_URL"));
  const name = decodeURIComponent(url.pathname.slice(1));
  url.pathname = "/postgres";
  const admin = new SQL(url.toString());
  try {
    const [exists] = await admin`select 1 from pg_database where datname = ${name}`;
    if (!exists) {
      await admin.unsafe(`create database "${name.replaceAll('"', '""')}"`);
      console.log(`Created database "${name}"`);
    }
  } finally {
    await admin.close();
  }
}

export async function migrate() {
  await db`create table if not exists app_users (
    login text primary key,
    password_hash text not null,
    created_at timestamptz not null default now()
  )`;
  await db`create table if not exists sessions (
    token text primary key,
    login text not null,
    expires_at timestamptz not null
  )`;
  await db`create table if not exists google_calendars (
    id serial primary key,
    name text not null,
    calendar_id text not null unique
  )`;
  await db`create table if not exists openproject_calendars (
    id serial primary key,
    name text not null,
    ics_url text not null unique
  )`;
  // one .ics <-> one Google calendar: both sides are UNIQUE, so no many-to-many
  await db`create table if not exists connections (
    id serial primary key,
    google_calendar_id int not null unique references google_calendars(id) on delete cascade,
    openproject_calendar_id int not null unique references openproject_calendars(id) on delete cascade,
    last_synced_at timestamptz
  )`;
  // What we pushed last time: lets us tell new / changed / removed events apart.
  await db`create table if not exists synced_events (
    connection_id int not null references connections(id) on delete cascade,
    uid text not null,
    hash text not null,
    google_event_id text not null,
    primary key (connection_id, uid)
  )`;
  await db`create table if not exists sync_errors (
    id serial primary key,
    connection_id int references connections(id) on delete set null,
    message text not null,
    created_at timestamptz not null default now()
  )`;
}
