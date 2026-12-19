-- Bill Splitter database schema.
-- Paste this whole file into the Supabase SQL editor and click "Run".
-- It is safe to run again: everything uses IF NOT EXISTS / OR REPLACE.
--
-- Security model: row level security is ON for every table and there are NO
-- policies, so the public "anon" key can read or write nothing. Only the
-- Netlify function, which uses the service role key, can access the data.
-- The browser never talks to Supabase directly.

create table if not exists public.bills (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 80),
  currency    text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  extra_cents integer not null default 0 check (extra_cents between -10000000 and 10000000),
  created_at  timestamptz not null default now()
);

create table if not exists public.items (
  id               uuid primary key default gen_random_uuid(),
  bill_id          uuid not null references public.bills (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 80),
  quantity         integer not null check (quantity between 1 and 99),
  unit_price_cents integer not null check (unit_price_cents between 0 and 10000000),
  position         integer not null default 0 check (position >= 0),
  created_at       timestamptz not null default now()
);

create table if not exists public.participants (
  id         uuid primary key default gen_random_uuid(),
  bill_id    uuid not null references public.bills (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);

-- "participant consumed numerator/denominator units of item" (1/1 = one
-- whole unit, 1/4 = a quarter of a shared plate, 4/3 = one and a third).
-- One row per (item, participant), stored in lowest terms by the API.
-- denominator max = MAX_DENOMINATOR in shared/types.ts.
create table if not exists public.claims (
  id             uuid primary key default gen_random_uuid(),
  item_id        uuid not null references public.items (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete cascade,
  numerator      integer not null check (numerator >= 1),
  denominator    integer not null check (denominator between 1 and 30),
  created_at     timestamptz not null default now(),
  constraint claims_item_participant_key unique (item_id, participant_id)
);

-- Lookups by bill, and cascades on delete.
create index if not exists items_bill_id_idx on public.items (bill_id, position);
create index if not exists participants_bill_id_idx on public.participants (bill_id, created_at);
create index if not exists claims_participant_id_idx on public.claims (participant_id);
-- (claims.item_id is covered by the unique constraint's index.)

-- One participant per name per bill, case-insensitive.
create unique index if not exists participants_bill_id_lower_name_key
  on public.participants (bill_id, lower(name));

-- Lock the tables down: RLS on, no policies => only the service role gets in.
alter table public.bills        enable row level security;
alter table public.items        enable row level security;
alter table public.participants enable row level security;
alter table public.claims       enable row level security;
