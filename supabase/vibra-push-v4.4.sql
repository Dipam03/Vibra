-- Vibra v4.4 — notification preferences, device registration, private dispatch queue.
begin;

create table if not exists public.push_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null check (length(token) between 24 and 4096),
  platform text not null default 'android' check (platform in ('android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, token)
);
create index if not exists vibra_push_devices_user_idx on public.push_devices(user_id);
alter table public.push_devices enable row level security;
create policy "push_devices_read_self" on public.push_devices for select to authenticated using (user_id=(select auth.uid()));
create policy "push_devices_insert_self" on public.push_devices for insert to authenticated with check (user_id=(select auth.uid()));
create policy "push_devices_update_self" on public.push_devices for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy "push_devices_delete_self" on public.push_devices for delete to authenticated using (user_id=(select auth.uid()));
revoke all on public.push_devices from anon,authenticated;
grant select,insert,update,delete on public.push_devices to authenticated;

create table if not exists public.push_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  messages boolean not null default true,
  likes boolean not null default true,
  comments boolean not null default true,
  follows boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.push_preferences enable row level security;
create policy "push_preferences_read_self" on public.push_preferences for select to authenticated using (user_id=(select auth.uid()));
create policy "push_preferences_insert_self" on public.push_preferences for insert to authenticated with check (user_id=(select auth.uid()));
create policy "push_preferences_update_self" on public.push_preferences for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
revoke all on public.push_preferences from anon,authenticated;
grant select,insert,update on public.push_preferences to authenticated;

create table if not exists public.push_dispatch_queue (
  notification_id uuid primary key references public.notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now(),
  attempts int not null default 0 check (attempts between 0 and 100),
  last_attempt_at timestamptz,
  completed_at timestamptz,
  last_error text
);
create index if not exists vibra_push_queue_pending_idx on public.push_dispatch_queue(created_at)
  where completed_at is null and attempts < 5;
alter table public.push_dispatch_queue enable row level security;
revoke all on public.push_dispatch_queue from public,anon,authenticated;
-- No RLS policy: never expose queue to client roles. service_role only.

create or replace function public.vibra_enqueue_push()
returns trigger language plpgsql security definer set search_path='' as $$
declare p public.push_preferences%rowtype;
begin
  if new.user_id is null or new.actor_id = new.user_id then return new; end if;
  select * into p from public.push_preferences where user_id=new.user_id;
  if found and (not p.enabled
    or (new.kind='message' and not p.messages)
    or (new.kind='like' and not p.likes)
    or (new.kind='comment' and not p.comments)
    or (new.kind in ('follow','follow_request','follow_accept') and not p.follows)) then
    return new;
  end if;
  insert into public.push_dispatch_queue(notification_id,user_id,kind)
  values(new.id,new.user_id,new.kind) on conflict do nothing;
  return new;
end $$;
revoke all on function public.vibra_enqueue_push() from public,anon,authenticated;
drop trigger if exists vibra_push_queue_after_notification on public.notifications;
create trigger vibra_push_queue_after_notification
after insert on public.notifications for each row execute function public.vibra_enqueue_push();

notify pgrst, 'reload schema';
commit;