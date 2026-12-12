
create table public.vibra_staff(account_id uuid primary key references public.profiles(id) on delete cascade, added_by uuid not null, added_at timestamptz not null default now());
create table public.vibra_account_sanctions(account_id uuid primary key references public.profiles(id) on delete cascade, strikes int not null default 0, suspended_until timestamptz);
create table public.vibra_moderation_cases(id uuid primary key default gen_random_uuid(), target_type text not null check(target_type in ('post','profile')), target_id uuid not null, owner_id uuid not null references public.profiles(id) on delete cascade, status text not null default 'open' check(status in ('open','hidden','restored','removed','dismissed')), video boolean not null default false, created_at timestamptz not null default now(), reviewed_at timestamptz, reviewer uuid, decision_reason text, unique(target_type,target_id));
create table public.vibra_reports(case_id uuid references public.vibra_moderation_cases(id) on delete cascade, reporter_id uuid references public.profiles(id) on delete cascade, reason text not null, details text not null default '', created_at timestamptz not null default now(), primary key(case_id,reporter_id));
create index vibra_reports_daily_idx on public.vibra_reports(case_id,created_at);
create table public.vibra_moderation_audit(id bigint generated always as identity primary key, actor uuid, action text not null, subject uuid, created_at timestamptz not null default now());
create table public.vibra_media_purge(path text primary key, case_id uuid not null references public.vibra_moderation_cases(id), created_at timestamptz not null default now());
create table public.vibra_support_tickets(id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade, subject text not null, status text not null default 'open' check(status in ('open','closed')), updated_at timestamptz not null default now(), created_at timestamptz not null default now());
create table public.vibra_support_messages(id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.vibra_support_tickets(id) on delete cascade, author_id uuid not null, from_staff boolean not null, body text not null, created_at timestamptz not null default now());
create index vibra_support_messages_ticket_idx on public.vibra_support_messages(ticket_id,created_at);
create table public.vibra_ads(id uuid primary key default gen_random_uuid(), title text not null, body text not null default '', url text not null, enabled boolean not null default true, created_at timestamptz not null default now());
create table public.vibra_ad_settings(id boolean primary key default true check(id), publisher text not null default '', slot text not null default '', enabled boolean not null default false);
insert into public.vibra_ad_settings(id) values(true);
do $$ declare t text; begin foreach t in array array['vibra_staff','vibra_account_sanctions','vibra_moderation_cases','vibra_reports','vibra_moderation_audit','vibra_media_purge','vibra_support_tickets','vibra_support_messages','vibra_ads','vibra_ad_settings'] loop execute format('alter table public.%I enable row level security',t); execute format('revoke all on public.%I from public,anon,authenticated',t);end loop;end $$;
create or replace function public.vibra_is_owner() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from auth.users u where u.id=auth.uid() and lower(u.email)='crodyto@gmail.com' and u.email_confirmed_at is not null) $$;
create or replace function public.vibra_is_reach_admin() returns boolean language sql stable security definer set search_path='' as $$ select public.vibra_is_owner() or exists(select 1 from public.vibra_staff s join auth.users u on u.id=s.account_id where s.account_id=auth.uid() and u.email_confirmed_at is not null) $$;
create or replace function public.vibra_is_suspended(p_account uuid) returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.vibra_account_sanctions s where s.account_id=p_account and s.suspended_until>now()) $$;
create or replace function public.vibra_post_public(p_post uuid) returns boolean language sql stable security definer set search_path='' as $$ select not exists(select 1 from public.vibra_moderation_cases c where c.target_type='post' and c.target_id=p_post and c.status in ('hidden','removed')) $$;
create or replace function public.vibra_post_visible(p_post uuid,p_owner uuid) returns boolean language sql stable security definer set search_path='' as $$ select (p_owner=auth.uid() and not exists(select 1 from public.vibra_moderation_cases c where c.target_type='post' and c.target_id=p_post and c.status='removed')) or (public.vibra_post_public(p_post) and not public.vibra_is_suspended(p_owner)) $$;
create or replace function public.vibra_can_change_post(p_post uuid) returns boolean language sql stable security definer set search_path='' as $$ select not exists(select 1 from public.vibra_moderation_cases c where c.target_type='post' and c.target_id=p_post and c.status in ('open','hidden')) $$;
create policy vibra_moderation_visibility on public.posts as restrictive for select to authenticated using(public.vibra_post_visible(id,user_id));
create policy vibra_moderation_owner_delete on public.posts as restrictive for delete to authenticated using(public.vibra_can_change_post(id));
create policy vibra_moderation_owner_edit on public.posts as restrictive for update to authenticated using(public.vibra_can_change_post(id)) with check(public.vibra_can_change_post(id));
create policy vibra_suspended_stories_visibility on public.stories as restrictive for select to authenticated using(user_id=auth.uid() or not public.vibra_is_suspended(user_id));
do $$ declare t text; begin foreach t in array array['posts','stories','comments','likes','messages','follows','post_media','story_likes','saved_posts','conversations'] loop if to_regclass('public.'||t) is not null then execute format('create policy vibra_suspension_insert on public.%I as restrictive for insert to authenticated with check(not public.vibra_is_suspended(auth.uid()))',t);end if;end loop;end $$;
create or replace function public.vibra_review_media(p_path text) returns boolean language sql stable security definer set search_path='' as $$ select public.vibra_is_reach_admin() and exists(select 1 from public.post_media pm join public.vibra_moderation_cases c on c.target_id=pm.post_id and c.target_type='post' where pm.storage_path=p_path and c.status in ('open','hidden')) $$;
create or replace function public.vibra_media_can_delete(p_path text) returns boolean language sql stable security definer set search_path='' as $$ select not exists(select 1 from public.post_media pm where pm.storage_path=p_path and not public.vibra_can_change_post(pm.post_id)) $$;
create policy vibra_moderation_media_delete_guard on storage.objects as restrictive for delete to authenticated using(bucket_id<>'media' or public.vibra_media_can_delete(name));
create policy vibra_moderation_review_media on storage.objects for select to authenticated using(bucket_id='media' and public.vibra_review_media(name));
create or replace function public.vibra_can_purge(p_path text) returns boolean language sql stable security definer set search_path='' as $$ select public.vibra_is_reach_admin() and exists(select 1 from public.vibra_media_purge p where p.path=p_path) $$;
create policy vibra_staff_purge_read on storage.objects for select to authenticated using(bucket_id='media' and public.vibra_can_purge(name));
create policy vibra_staff_purge_delete on storage.objects for delete to authenticated using(bucket_id='media' and public.vibra_can_purge(name));
create policy vibra_moderation_media_metadata_delete on public.post_media as restrictive for delete to authenticated using(public.vibra_can_change_post(post_id));
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check(kind in ('like','comment','follow','follow_request','follow_accept','message','mention','story_mention','story_like','friend_joined','moderation_hidden','moderation_removed','moderation_restored','account_suspended','support_reply'));
create or replace function public.vibra_notify_system(p_user uuid,p_kind text,p_target uuid) returns void language sql security definer set search_path='' as $$ insert into public.notifications(user_id,actor_id,kind,target_id) values(p_user,p_user,p_kind,p_target) $$;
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
 if c.status not in ('open','hidden') then return jsonb_build_object('status','reviewed');end if;
 if c.status='hidden' then return jsonb_build_object('status','under_review');end if;
 if (select count(*) from public.vibra_reports where reporter_id=who and created_at>now()-interval '24 hours')>=25 then raise exception 'Daily report limit reached';end if;
 insert into public.vibra_reports(case_id,reporter_id,reason,details) values(c.id,who,p_reason,coalesce(p_details,'')) on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=0 then return jsonb_build_object('status','already_reported');end if;
 select count(*),count(*) filter(where created_at>=now()-interval '24 hours') into total,daily from public.vibra_reports where case_id=c.id;
 if p_type='post' and (daily>=50 or total>=100) and c.status='open' then
 update public.vibra_moderation_cases set status='hidden' where id=c.id;perform public.vibra_notify_system(owner,'moderation_hidden',p_target);end if;
 return jsonb_build_object('status','submitted');
end $$;
create index vibra_reports_reporter_idx on public.vibra_reports(reporter_id,created_at);
create or replace function public.vibra_staff_role() returns jsonb language sql stable security definer set search_path='' as $$ select jsonb_build_object('staff',public.vibra_is_reach_admin(),'owner',public.vibra_is_owner()) $$;
create or replace function public.vibra_staff_set(p_account uuid,p_add boolean) returns void language plpgsql security definer set search_path='' as $$ begin
 if not public.vibra_is_owner() then raise exception 'Owner access required';end if;
 if p_account=auth.uid() or not exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id=p_account and u.email_confirmed_at is not null) then raise exception 'Select another verified account';end if;
 if p_add then insert into public.vibra_staff(account_id,added_by) values(p_account,auth.uid()) on conflict do nothing;else delete from public.vibra_staff where account_id=p_account;end if;
 insert into public.vibra_moderation_audit(actor,action,subject) values(auth.uid(),case when p_add then 'employee_added' else 'employee_removed' end,p_account);end $$;
create or replace function public.vibra_staff_list() returns jsonb language plpgsql stable security definer set search_path='' as $$ begin if not public.vibra_is_owner() then raise exception 'Owner access required';end if;return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'username',p.username,'display_name',p.display_name,'added_at',s.added_at)) from public.vibra_staff s join public.profiles p on p.id=s.account_id),'[]'::jsonb);end $$;
create or replace function public.vibra_cases(p_status text default 'active') returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 if not public.vibra_is_reach_admin() then raise exception 'Admin access denied';end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select c.*,pr.username, p.caption,(select count(*) from public.vibra_reports r where r.case_id=c.id) as reports,(select count(*) from public.vibra_reports r where r.case_id=c.id and r.created_at>=now()-interval '24 hours') as reports_today,
 (select coalesce(jsonb_agg(jsonb_build_object('reason',r.reason,'details',r.details,'created_at',r.created_at)),'[]') from (select reason,details,created_at from public.vibra_reports where case_id=c.id order by created_at desc limit 50) r) as reasons,
 (select coalesce(jsonb_agg(jsonb_build_object('path',pm.storage_path,'type',pm.media_type)),'[]') from public.post_media pm where pm.post_id=c.target_id and c.target_type='post' and c.status in ('open','hidden')) as media
 from public.vibra_moderation_cases c join public.profiles pr on pr.id=c.owner_id left join public.posts p on p.id=c.target_id and c.target_type='post' where (p_status='active' and c.status in ('open','hidden') or p_status='history' and c.status not in ('open','hidden')) order by (c.status='hidden') desc,c.created_at desc limit 100)x),'[]');end $$;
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
create or replace function public.vibra_purge_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$ begin if not public.vibra_is_reach_admin() then raise exception 'Admin access denied';end if;return coalesce((select jsonb_agg(path) from (select path from public.vibra_media_purge order by created_at limit 100)x),'[]');end $$;
create or replace function public.vibra_purge_done(p_paths text[]) returns void language plpgsql security definer set search_path='' as $$ begin if not public.vibra_is_reach_admin() then raise exception 'Admin access denied';end if;delete from public.vibra_media_purge p where p.path=any(p_paths) and not exists(select 1 from storage.objects o where o.bucket_id='media' and o.name=p.path);end $$;
create or replace function public.vibra_my_moderation() returns jsonb language sql stable security definer set search_path='' as $$ select jsonb_build_object('strikes',coalesce((select strikes from public.vibra_account_sanctions where account_id=auth.uid()),0),'suspended_until',(select suspended_until from public.vibra_account_sanctions where account_id=auth.uid()),'cases',coalesce((select jsonb_agg(jsonb_build_object('id',target_id,'status',status,'reason',decision_reason,'video',video)) from public.vibra_moderation_cases where owner_id=auth.uid() and status in ('hidden','removed','restored')),'[]')) $$;
create or replace function public.vibra_support_list(p_staff boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
 if auth.uid() is null or (p_staff and not public.vibra_is_reach_admin()) then raise exception 'Access denied';end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select t.*,p.username from public.vibra_support_tickets t join public.profiles p on p.id=t.user_id where p_staff or t.user_id=auth.uid() order by (t.status='open') desc,t.updated_at desc limit 100)x),'[]');end $$;
create or replace function public.vibra_support_open(p_subject text,p_body text) returns uuid language plpgsql security definer set search_path='' as $$ declare t uuid;begin if auth.uid() is null or length(btrim(p_subject)) not between 3 and 100 or length(btrim(p_body)) not between 3 and 2000 then raise exception 'Enter a subject and message';end if;
 if (select count(*) from public.vibra_support_tickets where user_id=auth.uid() and status='open')>=5 then raise exception 'Maximum five open tickets';end if;
 insert into public.vibra_support_tickets(user_id,subject) values(auth.uid(),btrim(p_subject)) returning id into t;
 insert into public.vibra_support_messages(ticket_id,author_id,from_staff,body) values(t,auth.uid(),false,btrim(p_body));return t;end $$;
create or replace function public.vibra_support_thread(p_ticket uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin if not exists(select 1 from public.vibra_support_tickets t where t.id=p_ticket and (t.user_id=auth.uid() or public.vibra_is_reach_admin())) then raise exception 'Access denied';end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from (select from_staff,body,created_at from public.vibra_support_messages where ticket_id=p_ticket order by created_at limit 300)x),'[]');end $$;
create or replace function public.vibra_support_reply(p_ticket uuid,p_body text,p_staff boolean default false,p_close boolean default false) returns void language plpgsql security definer set search_path='' as $$ declare t public.vibra_support_tickets;begin
 select * into t from public.vibra_support_tickets where id=p_ticket for update;
 if not found or auth.uid() is null or (p_staff and not public.vibra_is_reach_admin()) or (not p_staff and t.user_id<>auth.uid()) then raise exception 'Access denied';end if;
 if t.status='closed' then raise exception 'Ticket closed';end if;
 if length(btrim(coalesce(p_body,''))) not between 1 and 2000 and not (p_staff and p_close) then raise exception 'Enter a reply';end if;
 if length(btrim(coalesce(p_body,'')))>0 then insert into public.vibra_support_messages(ticket_id,author_id,from_staff,body) values(t.id,auth.uid(),p_staff,btrim(p_body));end if;
 update public.vibra_support_tickets set updated_at=now(),status=case when p_staff and p_close then 'closed' else status end where id=t.id;
 if p_staff then perform public.vibra_notify_system(t.user_id,'support_reply',t.id);end if;end $$;
create or replace function public.vibra_ads_list(p_staff boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$ begin if p_staff and not public.vibra_is_reach_admin() then raise exception 'Access denied';end if;
 return jsonb_build_object('ads',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from public.vibra_ads where enabled or p_staff order by created_at desc limit 30)x),'[]'),'google',(select to_jsonb(s) from public.vibra_ad_settings s));end $$;
create or replace function public.vibra_ads_save(p_id uuid,p_title text,p_body text,p_url text,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$ begin if not public.vibra_is_reach_admin() then raise exception 'Access denied';end if;
 if length(btrim(p_title)) not between 1 and 100 or length(coalesce(p_body,''))>300 or length(p_url)>1500 or p_url !~ '^https://[A-Za-z0-9.-]+([/:?#]|$)' then raise exception 'Valid HTTPS destination and title required';end if;
 if p_id is null then insert into public.vibra_ads(title,body,url,enabled) values(p_title,p_body,p_url,p_enabled);else update public.vibra_ads set title=p_title,body=p_body,url=p_url,enabled=p_enabled where id=p_id;end if;end $$;
create or replace function public.vibra_ads_google(p_publisher text,p_slot text,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$ begin if not public.vibra_is_reach_admin() then raise exception 'Access denied';end if;
 if p_enabled and (p_publisher !~ '^ca-pub-[0-9]{16}$' or p_slot !~ '^[0-9]{1,20}$') then raise exception 'Valid AdSense publisher and slot required';end if;
 update public.vibra_ad_settings set publisher=p_publisher,slot=p_slot,enabled=p_enabled where id=true;end $$;
create or replace function public.vibra_ranked_posts_v2(p_surface text,p_offset integer default 0,p_limit integer default 18,p_tag text default '',p_extras boolean default true)
returns table(id uuid,user_id uuid,caption text,location text,is_reel boolean,created_at timestamptz,reach_priority boolean)
language sql volatile security definer set search_path='' as $$
 with viewer as (select auth.uid() as who),
 candidates as materialized (
   select p.* from public.posts p cross join viewer v
   where v.who is not null and public.can_see_user(p.user_id) and public.vibra_post_public(p.id) and not public.vibra_is_suspended(p.user_id)
   and (p_surface in ('feed','explore') or p_surface='reels' and p.is_reel)
   and (coalesce(p_tag,'')='' or p.caption ilike '%#'||left(p_tag,80)||'%')
   order by p.created_at desc,p.id limit 350
 ), liked_creators as (
   select p.user_id,count(*) as weight from public.likes l join public.posts p on p.id=l.post_id cross join viewer v where l.user_id=v.who group by p.user_id
 ), saved_creators as (
   select p.user_id,count(*) as weight from public.saved_posts s join public.posts p on p.id=s.post_id cross join viewer v where s.user_id=v.who group by p.user_id
 ), watched_creators as (
   select p.user_id,count(*) as weight from public.reel_video_views rv join public.posts p on p.id=rv.reel_id cross join viewer v where rv.viewer_id=v.who group by p.user_id
 ), like_counts as (select l.post_id,count(*) as n from public.likes l join candidates c on c.id=l.post_id group by l.post_id),
 comment_counts as (select c.post_id,count(*) as n from public.comments c join candidates p on p.id=c.post_id group by c.post_id),
 scored as (
   select c.*, 9.0/(1+greatest(0,extract(epoch from(now()-c.created_at))/86400.0)/3)
    + case when exists(select 1 from public.follows f where f.follower_id=v.who and f.following_id=c.user_id and f.status='accepted') then 8 else 0 end
    + least(5.0,ln(1+coalesce(l.n,0))*1.5)+least(4.0,ln(1+coalesce(cm.n,0))*1.5)
    + least(5.0,ln(1+coalesce(lc.weight,0))*3)+least(5.0,ln(1+coalesce(sc.weight,0))*3.5)
    + least(4.0,ln(1+coalesce(wc.weight,0))*2)
    - case when exists(select 1 from public.post_views pv where pv.post_id=c.id and pv.user_id=v.who) or exists(select 1 from public.reel_video_views rv where rv.reel_id=c.id and rv.viewer_id=v.who) then 9 else 0 end as score
   from candidates c cross join viewer v left join like_counts l on l.post_id=c.id left join comment_counts cm on cm.post_id=c.id
   left join liked_creators lc on lc.user_id=c.user_id left join saved_creators sc on sc.user_id=c.user_id left join watched_creators wc on wc.user_id=c.user_id
 ), organic as materialized (
   select s.*,row_number() over(order by s.score desc,s.created_at desc,s.id) as rn from scored s
   order by s.score desc,s.created_at desc,s.id offset greatest(0,least(coalesce(p_offset,0),2000)) limit greatest(1,least(coalesce(p_limit,18),60))
 ), extra_candidates as (
   select c.creator_id,c.started_at,p.id,p.user_id,p.caption,p.location,p.is_reel,p.created_at
   from public.vibra_reach_campaigns c join public.profiles a on a.id=c.creator_id and not a.is_private cross join viewer v
   cross join lateral(select x.* from public.posts x where x.user_id=c.creator_id and public.vibra_post_public(x.id) and not public.vibra_is_suspended(x.user_id) and (p_surface in ('feed','explore') or p_surface='reels' and x.is_reel)
    and (coalesce(p_tag,'')='' or x.caption ilike '%#'||left(p_tag,80)||'%')
    order by x.created_at desc,x.id limit 1) p
   where p_extras and v.who is not null and c.creator_id<>v.who and c.target_accounts>0 and public.can_see_user(c.creator_id)
   and not exists(select 1 from organic o where o.user_id=c.creator_id)
   and not exists(select 1 from public.vibra_reach_impressions i where i.creator_id=c.creator_id and i.campaign_start=c.started_at and i.viewer_id=v.who)
   and not exists(select 1 from public.post_views pv join public.posts x on x.id=pv.post_id where pv.user_id=v.who and x.user_id=c.creator_id and pv.viewed_at>=c.started_at)
   and not exists(select 1 from public.reel_video_views rv join public.posts x on x.id=rv.reel_id where rv.viewer_id=v.who and x.user_id=c.creator_id and rv.first_viewed_at>=c.started_at)
   and (select count(*) from public.vibra_reach_impressions i where i.creator_id=c.creator_id and i.campaign_start=c.started_at)<c.target_accounts
   order by c.updated_at desc,p.created_at desc,p.id limit 3
 ), extras as materialized (
   select e.*,row_number() over(order by e.created_at desc,e.id) as rn from extra_candidates e
 ), offers as (
   insert into public.vibra_reach_offers(creator_id,campaign_start,viewer_id,post_id,expires_at)
   select e.creator_id,e.started_at,v.who,e.id,now()+interval '30 minutes' from extras e cross join viewer v
   on conflict(creator_id,campaign_start,viewer_id,post_id) do update set expires_at=excluded.expires_at
   returning post_id
 ), mix as (
   select o.id,o.user_id,o.caption,o.location,o.is_reel,o.created_at,false as is_extra,(o.rn-greatest(0,least(coalesce(p_offset,0),2000)))*10 as position from organic o
   union all
   select e.id,e.user_id,e.caption,e.location,e.is_reel,e.created_at,true,(e.rn*5-2)*10+1 from extras e join offers ofr on ofr.post_id=e.id
 )
 select m.id,m.user_id,m.caption,m.location,m.is_reel,m.created_at,m.is_extra from mix m order by m.position,m.id;
$$;
create or replace function public.vibra_visible_post_ids(p_ids uuid[]) returns uuid[] language sql stable security definer set search_path='' as $$ select coalesce(array_agg(p.id),array[]::uuid[]) from public.posts p where p.id=any(p_ids[1:200]) and public.can_see_user(p.user_id) and public.vibra_post_public(p.id) and not public.vibra_is_suspended(p.user_id) $$;
do $$ declare f record; begin for f in select p.oid::regprocedure as sig,p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('vibra_is_owner','vibra_is_suspended','vibra_post_public','vibra_post_visible','vibra_can_change_post','vibra_review_media','vibra_media_can_delete','vibra_can_purge','vibra_notify_system','vibra_report','vibra_staff_role','vibra_staff_set','vibra_staff_list','vibra_cases','vibra_review_case','vibra_purge_queue','vibra_purge_done','vibra_my_moderation','vibra_support_list','vibra_support_open','vibra_support_thread','vibra_support_reply','vibra_ads_list','vibra_ads_save','vibra_ads_google','vibra_visible_post_ids') loop execute format('revoke all on function %s from public,anon,authenticated',f.sig);if f.proname<>'vibra_notify_system' then execute format('grant execute on function %s to authenticated',f.sig);end if;end loop;end $$;
notify pgrst,'reload schema';