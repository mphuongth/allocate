-- When a fund's price was last set, separate from when its row was last edited
-- (#829).
--
-- The fund library showed the price's age from funds.updated_at, which the
-- funds_updated_at trigger stamps on every write. Changing a DCA amount or a
-- name therefore reported an hours-old price as "updated just now".

alter table public.funds
  add column if not exists nav_updated_at timestamptz not null default now();

comment on column public.funds.nav_updated_at is
  'When funds.nav was last written with a new price, or confirmed by a price refresh. Unlike updated_at, editing the name or the DCA settings does not move it.';

-- Existing rows start from updated_at. The true price time was never recorded;
-- this is the age already on screen, and the latest it can possibly be. A fund
-- with automatic pricing corrects itself at the next refresh.
--
-- funds_updated_at is held off for this one statement: the backfill edits no
-- fund, and that trigger overwrites updated_at unconditionally (see
-- 20260810000001).
alter table public.funds disable trigger funds_updated_at;

update public.funds set nav_updated_at = updated_at;

alter table public.funds enable trigger funds_updated_at;

-- Decided here rather than in each route, so every path that writes a price is
-- covered: the edit form, the refreshes, disable_fund_dca, and any added later.
-- Compared by value because DCA edits send the current price back unchanged.
--
-- A refresh that finds the same price has still confirmed it is current. That is
-- not visible in the row, so the refresh routes send nav_updated_at themselves
-- and a caller's own value is left alone.
create or replace function public.stamp_fund_nav_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.nav is distinct from old.nav
     and new.nav_updated_at is not distinct from old.nav_updated_at then
    new.nav_updated_at := now();
  end if;
  return new;
end;
$$;

create trigger funds_stamp_nav_updated_at
  before update on public.funds
  for each row
  execute function public.stamp_fund_nav_updated_at();
