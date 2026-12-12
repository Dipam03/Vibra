-- Server-authoritative delivery/seen receipts and per-person message removal.
alter table public.messages add column if not exists delivered_at timestamptz;
alter table public.messages add column if not exists hidden_by_sender boolean not null default false;
alter table public.messages add column if not exists hidden_by_recipient boolean not null default false;
create or replace function public.vibra_message_receipt_guard()
returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.created_at=now(); new.read_at=null; new.delivered_at=null;
   new.hidden_by_sender=false; new.hidden_by_recipient=false;
   return new;
 end if;
 if current_user in ('authenticated','anon') and
   (to_jsonb(new)-array['read_at','delivered_at']) is distinct from (to_jsonb(old)-array['read_at','delivered_at']) then
   raise exception 'Only message receipts can be updated directly';
 end if;
 new.read_at=case when old.read_at is not null then old.read_at when new.read_at is not null then now() else null end;
 new.delivered_at=case when old.delivered_at is not null then old.delivered_at when new.delivered_at is not null or new.read_at is not null and old.read_at is null then now() else null end;
 return new;
end $$;
drop trigger if exists vibra_message_receipt_guard on public.messages;
create trigger vibra_message_receipt_guard before insert or update on public.messages for each row execute function public.vibra_message_receipt_guard();
-- Visibility is per participant, not a destructive deletion of the other person's copy.
drop policy if exists "messages participants view" on public.messages;
create policy "messages participants view" on public.messages for select to authenticated using (
 exists(select 1 from public.conversations c where c.id=messages.conversation_id and
 (c.created_by=(select auth.uid()) or c.recipient_id=(select auth.uid())))
 and ((sender_id=(select auth.uid()) and not hidden_by_sender) or (sender_id<>(select auth.uid()) and not hidden_by_recipient))
);
drop policy if exists "messages mark read" on public.messages;
create policy "messages mark read" on public.messages for update to authenticated using (
 sender_id<>(select auth.uid()) and not hidden_by_recipient and
 exists(select 1 from public.conversations c where c.id=messages.conversation_id and (c.created_by=(select auth.uid()) or c.recipient_id=(select auth.uid())))
) with check (
 sender_id<>(select auth.uid()) and not hidden_by_recipient and
 exists(select 1 from public.conversations c where c.id=messages.conversation_id and (c.created_by=(select auth.uid()) or c.recipient_id=(select auth.uid())))
);
drop policy if exists "v3 messages unsend" on public.messages;
create policy "v3 messages unsend" on public.messages for delete to authenticated using (
 sender_id=(select auth.uid()) and (read_at is null or now()<=read_at+interval '24 hours')
);
create or replace function public.vibra_delete_message(p_message uuid,p_everyone boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare m public.messages%rowtype; who uuid=auth.uid();
begin
 if who is null then raise exception 'Sign in first'; end if;
 select x.* into m from public.messages x join public.conversations c on c.id=x.conversation_id
 where x.id=p_message and (c.created_by=who or c.recipient_id=who) for update of x;
 if not found then raise exception 'Message unavailable'; end if;
 if p_everyone then
  if m.sender_id<>who then raise exception 'Only the sender can delete for everyone'; end if;
  if m.read_at is not null and now()>m.read_at+interval '24 hours' then raise exception 'Delete for everyone expires 24 hours after the message is seen'; end if;
  delete from public.messages where id=m.id;
 else
  if m.sender_id=who then update public.messages set hidden_by_sender=true where id=m.id;
  else
   update public.messages set hidden_by_recipient=true where id=m.id;
   update public.notifications set is_read=true where message_id=m.id and user_id=who;
  end if;
 end if;
 return true;
end $$;
revoke all on function public.vibra_delete_message(uuid,boolean) from public,anon,authenticated;
grant execute on function public.vibra_delete_message(uuid,boolean) to authenticated;
create or replace function public.vibra_ack_push_delivery(p_notification uuid,p_device_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n public.notifications%rowtype;
begin
 select * into n from public.notifications where id=p_notification and kind='message' and message_id is not null;
 if not found or not exists(select 1 from public.push_devices d where d.user_id=n.user_id and d.platform='android' and d.direct_reply and encode(sha256(convert_to(d.token,'UTF8')),'hex')=p_device_hash) then return false; end if;
 update public.messages m set delivered_at=now() where m.id=n.message_id and m.sender_id=n.actor_id and m.conversation_id=n.target_id and not m.hidden_by_recipient and m.delivered_at is null;
 return true;
end $$;
revoke all on function public.vibra_ack_push_delivery(uuid,text) from public,anon,authenticated;
grant execute on function public.vibra_ack_push_delivery(uuid,text) to service_role;
notify pgrst,'reload schema';