// Runs the real Supabase migrations against PGlite (Postgres in WASM) with minimal
// stand-ins for Supabase's auth / storage / realtime schemas and roles.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(import.meta.dirname, '..', '..', 'supabase', 'migrations');

const SUPABASE_STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
-- Mirror hosted Supabase: new public objects are granted to the API roles by default,
-- so the migrations' explicit revokes are what actually protect the data.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(),
  bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;

create schema realtime;
create table realtime.sent (id serial primary key, payload jsonb, event text, topic text, private boolean);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
returns void language sql as $$
  insert into realtime.sent (payload, event, topic, private) values (payload, event, topic, private)
$$;
`;

export type Db = PGlite;

export async function createDb(): Promise<Db> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  }
  return db;
}

export async function createUser(db: Db, email: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id`,
    [email],
  );
  return rows[0].id;
}

type Role = { role: 'anon' } | { role: 'authenticated'; uid: string };

/** Run `fn` as a Supabase API role (RLS + grants enforced), then reset to superuser. */
export async function asRole<T>(db: Db, who: Role, fn: () => Promise<T>): Promise<T> {
  const claims = who.role === 'authenticated' ? JSON.stringify({ sub: who.uid, role: who.role }) : '';
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${who.role}`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
    await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
}

/** Call an RPC as a role and return its single scalar result. */
export async function rpc<T = unknown>(db: Db, who: Role, fn: string, args: unknown[] = []): Promise<T> {
  const params = args.map((_, i) => `$${i + 1}`).join(', ');
  return asRole(db, who, async () => {
    const { rows } = await db.query<{ r: T }>(`select public.${fn}(${params}) as r`, args);
    return rows[0].r;
  });
}

export const anon = { role: 'anon' } as const;
export const host = (uid: string) => ({ role: 'authenticated', uid }) as const;
