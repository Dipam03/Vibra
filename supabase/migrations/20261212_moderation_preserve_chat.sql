create or replace function public.vibra_report(p_type text,p_target uuid,p_reason text,p_details text default '') returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid=auth.uid(); owner uuid; c public.vibra_moderation_cases; v boolean=false; total int; daily int; inserted int;
begin
 if who is null or public.vibra_is_suspended(who) or not exists(select 1 from auth.users u where u.id=who and u.email_confirmed_at is not null) then raise exception 'Verified active account required';end if;
 if p_reason not in ('spam','harassment','hate','sexual','violence','copyright','scam','other') or length(coalesce(p_details,''))>1000 then raise exception 'Invalid reason';end if;
 if p_type='post' then select p.user_id,(p.is_reel or exists(select 1 from public.post_media pm where pm.post_id=p.id and pm.media_type='video')) into owner,v from public.posts p where p.id=p_target for update;
 elsif p_type='profile' then select p.id into owner from public.profiles p where p.id=p_target;
 else raise exception 'Invalid report';end if;
 if owner is null or owner=who or (p_type='post' and not public.can_see_user(owner)) then raise exception 'Target unavailable';end if;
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
create or replace function public.vibra_review_case(p_case uuid,p_decision text,p_reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.vibra_moderation_cases; n int; paths jsonb='[]'; end_at timestamptz;
begin
 if not public.vibra_is_reach_admin() then raise exception 'Admin access denied';end if;
 if length(btrim(coalesce(p_reason,'')))<3 or length(p_reason)>500 then raise exception 'Decision reason required';end if;
 select * into c from public.vibra_moderation_cases where id=p_case for update;
 if not found or c.status not in ('open','hidden') then raise exception 'Case already reviewed';end if;
 if c.owner_id=auth.uid() then raise exception 'Another staff member must review your own account';end if;
 if p_decision='restore' then update public.vibra_moderation_cases set status=case when c.target_type='post' then 'restored' else 'dismissed' end,reviewed_at=now(),reviewer=auth.uid(),decision_reason=p_reason where id=c.id;if c.status='hidden' then perform public.vibra_notify_system(c.owner_id,'moderation_restored',c.target_id);end if;
 elsif p_decision='remove' and c.target_type='post' then
  insert into public.vibra_media_purge(path,case_id) select storage_path,c.id from public.post_media where post_id=c.target_id on conflict do nothing;
  select coalesce(jsonb_agg(path),'[]') into paths from public.vibra_media_purge where case_id=c.id;
  update public.vibra_moderation_cases set status='removed',reviewed_at=now(),reviewer=auth.uid(),decision_reason=p_reason where id=c.id;
  update public.messages set body=case when length(btrim(coalesce(body,'')))=0 and media_path is null then 'Shared content is no longer available.' else body end,shared_post_id=null where shared_post_id=c.target_id;
  delete from public.posts where id=c.target_id;
  perform public.vibra_notify_system(c.owner_id,'moderation_removed',c.target_id);
  if c.video then
   insert into public.vibra_account_sanctions(account_id,strikes) values(c.owner_id,1) on conflict(account_id) do update set strikes=public.vibra_account_sanctions.strikes+1 returning strikes into n;
   if n%7=0 then update public.vibra_account_sanctions set suspended_until=greatest(coalesce(suspended_until,now()),now())+interval '3 months' where account_id=c.owner_id returning suspended_until into end_at;perform public.vibra_notify_system(c.owner_id,'account_suspended',c.owner_id);end if;
  end if;
 elsif p_decision='suspend' and c.target_type='profile' then
  insert into public.vibra_account_sanctions(account_id,suspended_until) values(c.owner_id,now()+interval '3 months') on conflict(account_id) do update set suspended_until=greatest(coalesce(public.vibra_account_sanctions.suspended_until,now()),now()+interval '3 months');
  update public.vibra_moderation_cases set status='removed',reviewed_at=now(),reviewer=auth.uid(),decision_reason=p_reason where id=c.id;
  perform public.vibra_notify_system(c.owner_id,'account_suspended',c.owner_id);
 else raise exception 'Invalid decision';end if;
 insert into public.vibra_moderation_audit(actor,action,subject) values(auth.uid(),p_decision,c.id);
 return jsonb_build_object('purge_paths',paths);
end $$;
notify pgrst,'reload schema';