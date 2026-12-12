-- Search-only administration, independently ranked organic and additional placements.
create or replace function public.vibra_admin_accounts(p_query text default '')
returns table(id uuid,username text,display_name text,is_private boolean,target_accounts integer,reached_accounts bigint)
language plpgsql stable security definer set search_path='' as $$
declare term text=lower(btrim(coalesce(p_query,'')));
begin
 if not public.vibra_is_reach_admin() then raise exception 'Admin access denied'; end if;
 if char_length(term)<2 or char_length(term)>80 then return; end if;
 term=ltrim(term,'@');
 if char_length(term)<2 then return; end if;
 return query select p.id,p.username,p.display_name,p.is_private,coalesce(c.target_accounts,0),
 (select count(*) from public.vibra_reach_impressions i where i.creator_id=p.id and i.campaign_start=c.started_at)
 from public.profiles p left join public.vibra_reach_campaigns c on c.creator_id=p.id
 where p.id::text=term or position(term in lower(p.username))>0 or position(term in lower(p.display_name))>0
 order by (lower(p.username)=term or p.id::text=term) desc,p.username limit 25;
end $$;
create table if not exists public.vibra_reach_offers (
 creator_id uuid not null references public.profiles(id) on delete cascade,
 campaign_start timestamptz not null,
 viewer_id uuid not null references public.profiles(id) on delete cascade,
 post_id uuid not null references public.posts(id) on delete cascade,
 expires_at timestamptz not null,
 primary key(creator_id,campaign_start,viewer_id,post_id)
);
alter table public.vibra_reach_offers enable row level security;
revoke all on public.vibra_reach_offers from public,anon,authenticated;
create index if not exists vibra_reach_offers_expiry_idx on public.vibra_reach_offers(expires_at);
create index if not exists vibra_posts_reels_recent_idx on public.posts(created_at desc) where is_reel;
create or replace function public.vibra_ranked_posts_v2(p_surface text,p_offset integer default 0,p_limit integer default 18,p_tag text default '',p_extras boolean default true)
returns table(id uuid,user_id uuid,caption text,location text,is_reel boolean,created_at timestamptz,reach_priority boolean)
language sql volatile security definer set search_path='' as $$
 with viewer as (select auth.uid() as who),
 candidates as materialized (
   select p.* from public.posts p cross join viewer v
   where v.who is not null and public.can_see_user(p.user_id)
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
   cross join lateral(select x.* from public.posts x where x.user_id=c.creator_id and (p_surface in ('feed','explore') or p_surface='reels' and x.is_reel)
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
-- Previous app versions keep the original page size and organic-only behavior.
create or replace function public.vibra_ranked_posts(p_surface text,p_offset integer default 0,p_limit integer default 18,p_tag text default '')
returns table(id uuid,user_id uuid,caption text,location text,is_reel boolean,created_at timestamptz,reach_priority boolean)
language sql volatile security definer set search_path='' as $$
 select * from public.vibra_ranked_posts_v2(p_surface,p_offset,p_limit,p_tag,false);
$$;
create or replace function public.vibra_record_reach_impression(p_post uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare who uuid=auth.uid(); creator uuid; c public.vibra_reach_campaigns%rowtype;
begin
 if who is null then return false; end if;
 select p.user_id into creator from public.posts p where p.id=p_post;
 if creator is null or creator=who or not public.can_see_user(creator) or not exists(select 1 from public.profiles p where p.id=creator and not p.is_private) then return false; end if;
 select * into c from public.vibra_reach_campaigns where creator_id=creator and target_accounts>0 for update;
 if not found or not exists(select 1 from public.vibra_reach_offers o where o.creator_id=creator and o.campaign_start=c.started_at and o.viewer_id=who and o.post_id=p_post and o.expires_at>now()) then return false; end if;
 if (select count(*) from public.vibra_reach_impressions i where i.creator_id=creator and i.campaign_start=c.started_at)>=c.target_accounts then return false; end if;
 insert into public.vibra_reach_impressions(creator_id,campaign_start,viewer_id) values(creator,c.started_at,who) on conflict do nothing;
 return true;
end $$;
revoke all on function public.vibra_ranked_posts_v2(text,integer,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.vibra_ranked_posts_v2(text,integer,integer,text,boolean) to authenticated;
notify pgrst,'reload schema';