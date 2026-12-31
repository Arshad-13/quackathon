-- Our own tables. Better Auth creates "user", "session", "account" and "verification" first.
-- Safe to run again.
create table if not exists saved_plan (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" (id) on delete cascade,
  plan jsonb not null,
  watched boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- When the daily job last took this plan, so that a second run on the same day skips it.
  claimed_at timestamptz
);
create index if not exists saved_plan_user on saved_plan (user_id);
create index if not exists saved_plan_watched on saved_plan (claimed_at nulls first) where watched;

create table if not exists plan_check (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references saved_plan (id) on delete cascade,
  checked_at timestamptz not null default now(),
  trigger text not null check (trigger in ('daily', 'manual')),
  report jsonb,
  error text,
  check ((report is null) <> (error is null))
);
create index if not exists plan_check_latest on plan_check (plan_id, checked_at desc);
