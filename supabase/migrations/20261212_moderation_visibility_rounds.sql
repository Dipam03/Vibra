create or replace function public.can_see_user(target_id uuid) returns boolean language sql stable security definer set search_path='' as $$ select auth.uid() is not null and (target_id=auth.uid() or not public.vibra_is_suspended(target_id)) and not exists(select 1 from public.blocks b where (b.blocker_id=auth.uid() and b.blocked_id=target_id) or (b.blocked_id=auth.uid() and b.blocker_id=target_id)) and exists(select 1 from public.profiles p where p.id=target_id and (p.id=auth.uid() or not p.is_private or exists(select 1 from public.follows f where f.follower_id=auth.uid() and f.following_id=target_id and f.status='accepted'))) $$;
create or replace function public.vibra_is_reach_admin() returns boolean language sql stable security definer set search_path='' as $$ select public.vibra_is_owner() or (not public.vibra_is_suspended(auth.uid()) and exists(select 1 from public.vibra_staff s join auth.users u on u.id=s.account_id where s.account_id=auth.uid() and u.email_confirmed_at is not null)) $$;
create or replace function public.vibra_report(p_type text,p_target uuid,p_reason text,p_details text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid=auth.uid(); owner uuid; c public.vibra_moderation_cases; v boolean=false; total int; daily int; inserted int;
begin
 if who is null or public.vibra_is_suspended(who) or not exists(select 1 from auth.users u where u.id=who and u.email_confirmed_at is not null) then raise exception 'Verified active account required';end if;
 if p_reason not in ('spam','harassment','hate','sexual','violence','copyright','scam','other') or length(coalesce(p_details,''))>1000 then raise exception 'Invalid reason';end if;
 if p_type='post' then select p.user_id,(p.is_reel or exists(select 1 from public.post_media pm where pm.post_id=p.id and pm.media_type='video')) into owner,v from public.posts p where p.id=p_target for update;
 elsif p_type='profile' then select p.id into owner from public.profiles p where p.id=p_target;
 else raise exception 'Invalid report';end if;
 if owner is null or owner=who or not public.can_see_user(owner) then raise exception 'Target unavailable';end if;
 insert into public.vibra_moderation_cases(target_type,target_id,owner_id,video) values(p_type,p_target,owner,v) on conflict(target_type,target_id) do nothing;
 select * into c from public.vibra_moderation_cases where target_type=p_type and target_id=p_target for update;
 if c.status='removed' then return jsonb_build_object('status','reviewed');end if;
 if c.status='hidden' then return jsonb_build_object('status','under_review');end if;
 if (select count(*) from public.vibra_reports where reporter_id=who and created_at>now()-interval '24 hours')>=25 then raise exception 'Daily report limit reached';end if;
 insert into public.vibra_reports(case_id,reporter_id,reason,details) values(c.id,who,p_reason,coalesce(p_details,'')) on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=0 then return jsonb_build_object('status','already_reported');end if;
 if c.status in ('restored','dismissed') then update public.vibra_moderation_cases set status='open' where id=c.id;end if;
 select count(*),count(*) filter(where created_at>=now()-interval '24 hours') into total,daily from public.vibra_reports where case_id=c.id and created_at>coalesce(c.reviewed_at,'-infinity'::timestamptz);
 if p_type='post' and (daily>=50 or total>=100) then update public.vibra_moderation_cases set status='hidden' where id=c.id;perform public.vibra_notify_system(owner,'moderation_hidden',p_target);end if;
 return jsonb_build_object('status','submitted');
end $$;
create or replace function public.vibra_post_card_stats(p_ids uuid[])
returns table(post_id uuid,like_count bigint,comment_count bigint,liked boolean,saved boolean)
language sql stable security definer set search_path='' as $$
 with wanted as materialized(
  select p.id from public.posts p where p.id=any(p_ids[1:120]) and public.can_see_user(p.user_id) and public.vibra_post_visible(p.id,p.user_id)
 ), likes as(select l.post_id,count(*) as n,bool_or(l.user_id=auth.uid()) as liked from public.likes l join wanted w on w.id=l.post_id group by l.post_id),
 comments as(select c.post_id,count(*) as n from public.comments c join wanted w on w.id=c.post_id group by c.post_id)
 select w.id,coalesce(l.n,0),coalesce(c.n,0),coalesce(l.liked,false),
 exists(select 1 from public.saved_posts s where s.post_id=w.id and s.user_id=auth.uid())
 from wanted w left join likes l on l.post_id=w.id left join comments c on c.post_id=w.id;
$$;
revoke all on function public.vibra_post_card_stats(uuid[]) from public,anon,authenticated;
grant execute on function public.vibra_post_card_stats(uuid[]) to authenticated;
notify pgrst,'reload schema';create or replace function public.vibra_record_reach_impression(p_post uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare who uuid=auth.uid(); creator uuid; c public.vibra_reach_campaigns%rowtype;
begin
 if who is null then return false; end if;
 select p.user_id into creator from public.posts p where p.id=p_post;
 if creator is null or not public.vibra_post_public(p_post) or creator=who or not public.can_see_user(creator) or not exists(select 1 from public.profiles p where p.id=creator and not p.is_private) then return false; end if;
 select * into c from public.vibra_reach_campaigns where creator_id=creator and target_accounts>0 for update;
 if not found or not exists(select 1 from public.vibra_reach_offers o where o.creator_id=creator and o.campaign_start=c.started_at and o.viewer_id=who and o.post_id=p_post and o.expires_at>now()) then return false; end if;
 if (select count(*) from public.vibra_reach_impressions i where i.creator_id=creator and i.campaign_start=c.started_at)>=c.target_accounts then return false; end if;
 insert into public.vibra_reach_impressions(creator_id,campaign_start,viewer_id) values(creator,c.started_at,who) on conflict do nothing;
 return true;
end $$;
notify pgrst,'reload schema';