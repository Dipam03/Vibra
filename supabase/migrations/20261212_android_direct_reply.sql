-- Android notification direct reply capability; existing devices retain legacy FCM delivery.
alter table public.push_devices add column if not exists direct_reply boolean not null default false;
create table if not exists public.push_direct_replies (
 notification_id uuid primary key references public.notifications(id) on delete cascade,
 device_hash text not null,
 created_at timestamptz not null default now()
);
alter table public.push_direct_replies enable row level security;
revoke all on public.push_direct_replies from public,anon,authenticated;
create or replace function public.vibra_direct_reply(p_notification uuid,p_device_hash text,p_body text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n public.notifications%rowtype; inserted uuid;
begin
  if p_body is null or char_length(btrim(p_body)) not between 1 and 4000 then raise exception 'Invalid reply'; end if;
  select * into n from public.notifications where id=p_notification and kind='message' and message_id is not null;
  if not found or not exists(select 1 from public.push_devices d where d.user_id=n.user_id and d.platform='android' and d.direct_reply and encode(sha256(convert_to(d.token,'UTF8')),'hex')=p_device_hash) then
    raise exception 'Reply unavailable';
  end if;
  if exists(select 1 from public.push_direct_replies where notification_id=p_notification and device_hash=p_device_hash) then return true; end if;
  perform set_config('request.jwt.claim.sub',n.user_id::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',n.user_id::text,'role','authenticated')::text,true);
  if not public.vibra_can_send_dm(n.target_id,n.user_id) then raise exception 'Reply unavailable'; end if;
  insert into public.push_direct_replies(notification_id,device_hash) values(p_notification,p_device_hash) on conflict do nothing returning notification_id into inserted;
  if inserted is null then raise exception 'Reply already sent'; end if;
  insert into public.messages(conversation_id,sender_id,body) values(n.target_id,n.user_id,btrim(p_body));
  update public.notifications set is_read=true where id=n.id;
  return true;
end $$;
revoke all on function public.vibra_direct_reply(uuid,text,text) from public,anon,authenticated;
grant execute on function public.vibra_direct_reply(uuid,text,text) to service_role;
notify pgrst,'reload schema';