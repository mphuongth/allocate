-- Bonuses: money received on top of the salary, written down to compare one year
-- with another. A log and nothing else: no total, plan or goal reads this table.
-- The money itself is recorded where it went, as a deposit or a purchase.

create table if not exists public.bonuses (
  bonus_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  amount_vnd bigint not null check (amount_vnd > 0),
  received_date date not null,
  note text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bonuses is
  'Bonuses received, for comparing years. Counted in no asset, plan or goal.';

create index if not exists bonuses_user_received_idx on public.bonuses (user_id, received_date);

alter table public.bonuses enable row level security;

create policy "bonuses_select" on public.bonuses
  for select to authenticated using (user_id = auth.uid());
create policy "bonuses_insert" on public.bonuses
  for insert to authenticated with check (user_id = auth.uid());
create policy "bonuses_update" on public.bonuses
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "bonuses_delete" on public.bonuses
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.bonuses to authenticated;
grant all on public.bonuses to service_role;
