-- Identify the exact message for push delivery, preserving existing conversation links.
alter table public.notifications add column if not exists message_id uuid references public.messages(id) on delete cascade;
create index if not exists notifications_message_id_idx on public.notifications(message_id) where message_id is not null;
CREATE OR REPLACE FUNCTION public.vibra_notify_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare recipient uuid;
begin
  if tg_table_name='likes' then
    select user_id into recipient from public.posts where id=new.post_id;
    if recipient is distinct from new.user_id then
      insert into public.notifications(user_id,actor_id,kind,target_id) values(recipient,new.user_id,'like',new.post_id);
    end if;
  elsif tg_table_name='comments' then
    select user_id into recipient from public.posts where id=new.post_id;
    if recipient is distinct from new.user_id then
      insert into public.notifications(user_id,actor_id,kind,target_id) values(recipient,new.user_id,'comment',new.post_id);
    end if;
  elsif tg_table_name='follows' then
    if tg_op='INSERT' then
      insert into public.notifications(user_id,actor_id,kind,target_id)
        values(new.following_id,new.follower_id,case when new.status='pending' then 'follow_request' else 'follow' end,new.follower_id);
    elsif old.status='pending' and new.status='accepted' then
      insert into public.notifications(user_id,actor_id,kind,target_id)
        values(new.follower_id,new.following_id,'follow_accept',new.following_id);
    end if;
  elsif tg_table_name='messages' then
    select case when c.created_by=new.sender_id then c.recipient_id else c.created_by end
       into recipient from public.conversations c where c.id=new.conversation_id;
    if recipient is not null then
      insert into public.notifications(user_id,actor_id,kind,target_id,message_id) values(recipient,new.sender_id,'message',new.conversation_id,new.id);
    end if;
  end if;
  return new;
end;$function$;
notify pgrst, 'reload schema';