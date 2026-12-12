create or replace function public.vibra_post_card_stats(p_ids uuid[])
returns table(post_id uuid,like_count bigint,comment_count bigint,liked boolean,saved boolean)
language sql stable security definer set search_path='' as $$
 with wanted as materialized(
  select p.id from public.posts p where p.id=any(p_ids[1:120]) and public.can_see_user(p.user_id)
 ), likes as(select l.post_id,count(*) as n,bool_or(l.user_id=auth.uid()) as liked from public.likes l join wanted w on w.id=l.post_id group by l.post_id),
 comments as(select c.post_id,count(*) as n from public.comments c join wanted w on w.id=c.post_id group by c.post_id)
 select w.id,coalesce(l.n,0),coalesce(c.n,0),coalesce(l.liked,false),
 exists(select 1 from public.saved_posts s where s.post_id=w.id and s.user_id=auth.uid())
 from wanted w left join likes l on l.post_id=w.id left join comments c on c.post_id=w.id;
$$;
revoke all on function public.vibra_post_card_stats(uuid[]) from public,anon,authenticated;
grant execute on function public.vibra_post_card_stats(uuid[]) to authenticated;
notify pgrst,'reload schema';