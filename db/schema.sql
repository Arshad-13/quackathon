-- Our own tables. Better Auth creates "user", "session", "account" and "verification" first.
-- Safe to run again. Plans and reports are json, not jsonb, which would reorder their keys.
create table if not exists saved_plan (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" (id) on delete cascade,
  plan json not null,
  -- Raised by every change to the plan, so that a check of an older version never counts as current.
  revision integer not null default 1,
  watched boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- When the daily job last took this plan, so that a second run on the same day skips it.
  claimed_at timestamptz
);
create index if not exists saved_plan_user on saved_plan (user_id);
create index if not exists saved_plan_watched on saved_plan (claimed_at nulls first) where watched;
-- NULL enabled means the owner has never overridden the optional team destination.
alter table saved_plan add column if not exists discord_enabled boolean;
alter table saved_plan add column if not exists discord_webhook text;

create table if not exists plan_check (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references saved_plan (id) on delete cascade,
  revision integer not null,
  -- When the check started.
  checked_at timestamptz not null default now(),
  trigger text not null check (trigger in ('daily', 'manual')),
  report json,
  error text,
  check ((report is null) <> (error is null))
);
create index if not exists plan_check_latest on plan_check (plan_id, checked_at desc);
-- Claim one Discord delivery attempt per persisted check, including across cron workers.
alter table plan_check add column if not exists discord_attempted_at timestamptz;

-- The limits are functions because counting is only safe after the lock: inside a volatile function
-- each statement sees what others committed while we waited.
create or replace function add_plan(owner text, content json, max_plans int) returns uuid
language plpgsql as $$
declare
  added uuid;
begin
  perform pg_advisory_xact_lock(hashtext('factlock.plans'), hashtext(owner));
  if (select count(*) from saved_plan where user_id = owner) >= max_plans then
    return null;
  end if;
  insert into saved_plan (user_id, plan) values (owner, content) returning id into added;
  return added;
end
$$;

-- Changes the plan, the watching, or both, and nothing at all when either is refused.
-- `expected` is the revision the new content was made from.
drop function if exists change_plan(text, uuid, json, boolean, int, int);
create or replace function change_plan(
  owner text, target uuid, content json, expected int, watch boolean, max_watched int, max_overall int
) returns text
language plpgsql as $$
declare
  watching boolean;
  current_revision int;
begin
  if watch then
    perform pg_advisory_xact_lock(hashtext('factlock.watched'), 0);
  end if;
  select watched, revision into watching, current_revision
    from saved_plan where id = target and user_id = owner for update;
  if not found then
    return 'missing';
  end if;
  if content is not null and expected is distinct from current_revision then
    return 'stale';
  end if;
  if watch and not watching then
    if (select count(*) from saved_plan where user_id = owner and watched) >= max_watched then
      return 'too_many_watched';
    end if;
    if (select count(*) from saved_plan where watched) >= max_overall then
      return 'watching_full';
    end if;
  end if;
  update saved_plan set
    -- Compared as jsonb, so that the order of keys is not an edit.
    revision = revision + case when content::jsonb <> plan::jsonb then 1 else 0 end,
    updated_at = case when content::jsonb <> plan::jsonb then now() else updated_at end,
    plan = coalesce(content, plan),
    watched = coalesce(watch, watched)
  where id = target and user_id = owner;
  return 'ok';
end
$$;
