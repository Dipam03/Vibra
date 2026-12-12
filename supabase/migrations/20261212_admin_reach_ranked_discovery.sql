-- Admin-owned distribution campaigns. No public write access; counts are distinct actual viewer accounts.
create table if not exists public.vibra_reach_campaigns (
 creator_id uuid primary key references public.profiles(id) on delete cascade,
 target_accounts integer not null check(target_accounts between 0 and 1000000),
 started_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.vibra_reach_impressions (
 creator_id uuid not null references public.profiles(id) on delete cascade,
 campaign_start timestamptz not null,
 viewer_id uuid not null references public.profiles(id) on delete cascade,
 viewed_at timestamptz not null default now(),
 primary key(creator_id,campaign_start,viewer_id)
);
alter table public.vibra_reach_campaigns enable row level security;
alter table public.vibra_reach_impressions enable row level security;
revoke all on public.vibra_reach_campaigns,public.vibra_reach_impressions from public,anon,authenticated;
create or replace function public.vibra_is_reach_admin()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=(select auth.uid()) and lower(u.email)='crodyto@gmail.com' and u.email_confirmed_at is not null);
$$;
revoke all on function public.vibra_is_reach_admin() from public,anon,authenticated;
grant execute on function public.vibra_is_reach_admin() to authenticated;
create or replace function public.vibra_admin_accounts(p_query text default '')
returns table(id uuid,username text,display_name text,is_private boolean,target_accounts integer,reached_accounts bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.vibra_is_reach_admin() then raise exception 'Admin access denied'; end if;
 return query select p.id,p.username,p.display_name,p.is_private,coalesce(c.target_accounts,0),
 (select count(*) from public.vibra_reach_impressions i where i.creator_id=p.id and i.campaign_start=c.started_at)
 from public.profiles p left join public.vibra_reach_campaigns c on c.creator_id=p.id
 where p.username ilike '%'||left(coalesce(p_query,''),80)||'%' or p.display_name ilike '%'||left(coalesce(p_query,''),80)||'%'
 order by (coalesce(c.target_accounts,0)>0) desc,p.username limit 50;
end $$;
create or replace function public.vibra_admin_set_reach(p_account uuid,p_target integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.vibra_is_reach_admin() then raise exception 'Admin access denied'; end if;
 if p_target is null or p_target not between 0 and 1000000 then raise exception 'Invalid reach target'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_account and (p_target=0 or not p.is_private)) then raise exception 'Select a public account'; end if;
 insert into public.vibra_reach_campaigns(creator_id,target_accounts) values(p_account,p_target)
 on conflict(creator_id) do update set target_accounts=excluded.target_accounts,updated_at=now(),
 started_at=case when vibra_reach_campaigns.target_accounts=0 and excluded.target_accounts>0 then now() else vibra_reach_campaigns.started_at end;
 return true;
end $$;
-- A visible or watched post can count once per eligible real viewer/account per campaign.
create or replace function public.vibra_record_reach_impression(p_post uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare who uuid=auth.uid(); creator uuid; c public.vibra_reach_campaigns%rowtype;
begin
 if who is null then return false; end if;
 select p.user_id into creator from public.posts p where p.id=p_post;
 if creator is null or creator=who or not public.can_see_user(creator) or not exists(select 1 from public.profiles p where p.id=creator and not p.is_private) then return false; end if;
 select * into c from public.vibra_reach_campaigns where creator_id=creator and target_accounts>0 for update;
 if not found or (select count(*) from public.vibra_reach_impressions i where i.creator_id=creator and i.campaign_start=c.started_at)>=c.target_accounts then return false; end if;
 insert into public.vibra_reach_impressions(creator_id,campaign_start,viewer_id) values(creator,c.started_at,who) on conflict do nothing;
 return true;
end $$;
create or replace function public.vibra_ranked_posts(p_surface text,p_offset integer default 0,p_limit integer default 18,p_tag text default '')
returns table(id uuid,user_id uuid,caption text,location text,is_reel boolean,created_at timestamptz,reach_priority boolean)
language sql stable security definer set search_path='' as $$
 with viewer as (select auth.uid() as who),
 eligible as (
   select p.*,exists(select 1 from public.vibra_reach_campaigns c join public.profiles pr on pr.id=c.creator_id
    where c.creator_id=p.user_id and c.target_accounts>0 and not pr.is_private and p.user_id<>v.who
    and not exists(select 1 from public.vibra_reach_impressions i where i.creator_id=c.creator_id and i.campaign_start=c.started_at and i.viewer_id=v.who)
    and (select count(*) from public.vibra_reach_impressions i where i.creator_id=c.creator_id and i.campaign_start=c.started_at)<c.target_accounts) as boosted
   from public.posts p cross join viewer v
   where v.who is not null and public.can_see_user(p.user_id)
   and (p_surface in ('feed','explore') or p_surface='reels' and p.is_reel)
   and (coalesce(p_tag,'')='' or p.caption ilike '%#'||left(p_tag,80)||'%')
   order by p.created_at desc limit 600
 ), scored as (
   select e.*, 8.0/(1+greatest(0,extract(epoch from(now()-e.created_at))/86400.0)/4)
    + case when exists(select 1 from public.follows f where f.follower_id=v.who and f.following_id=e.user_id and f.status='accepted') then 8 else 0 end
    + least(5.0,ln(1+(select count(*) from public.likes l where l.post_id=e.id))*1.5)
    + least(4.0,ln(1+(select count(*) from public.comments c where c.post_id=e.id))*1.5)
    + case when exists(select 1 from public.likes l join public.posts p on p.id=l.post_id where l.user_id=v.who and p.user_id=e.user_id) then 4 else 0 end
    - case when exists(select 1 from public.post_views pv where pv.post_id=e.id and pv.user_id=v.who) then 6 else 0 end as organic_score
   from eligible e cross join viewer v
 ), numbered as (select s.*,row_number() over(partition by s.boosted order by s.organic_score desc,s.created_at desc,s.id) as rn from scored s)
 select n.id,n.user_id,n.caption,n.location,n.is_reel,n.created_at,n.boosted from numbered n
 order by case when n.boosted then (n.rn-1)*5+3 else n.rn+floor((n.rn-1)/4.0) end,n.organic_score desc,n.id
 offset greatest(0,least(coalesce(p_offset,0),2000)) limit greatest(1,least(coalesce(p_limit,18),60));
$$;
revoke all on function public.vibra_admin_accounts(text),public.vibra_admin_set_reach(uuid,integer),public.vibra_record_reach_impression(uuid),public.vibra_ranked_posts(text,integer,integer,text) from public,anon,authenticated;
grant execute on function public.vibra_admin_accounts(text),public.vibra_admin_set_reach(uuid,integer),public.vibra_record_reach_impression(uuid),public.vibra_ranked_posts(text,integer,integer,text) to authenticated;
notify pgrst,'reload schema';