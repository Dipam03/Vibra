-- Vibra v4.5 - private social activity routing and network suggestions
ALTER TABLE public.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('like','comment','follow','follow_request','follow_accept','message','mention','story_mention','story_like','friend_joined'));
ALTER TABLE public.push_preferences ADD COLUMN IF NOT EXISTS mentions boolean NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS stories boolean NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS suggestions boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS vibra_activity_dedup_idx ON public.notifications(user_id,actor_id,kind,target_id) WHERE kind IN ('mention','story_mention','story_like','friend_joined');
CREATE INDEX IF NOT EXISTS vibra_notifications_unread_kind_idx ON public.notifications(user_id,kind) WHERE NOT is_read;
CREATE OR REPLACE FUNCTION public.vibra_notify_mentions_v45() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE content text; actor uuid; owner_id uuid; dest uuid; k text; recipient uuid;
BEGIN
  actor:=NEW.user_id;
  IF TG_TABLE_NAME='comments' THEN
    content:=NEW.body; dest:=NEW.post_id; k:='mention';
    SELECT user_id INTO owner_id FROM public.posts WHERE id=dest;
  ELSIF TG_TABLE_NAME='posts' THEN
    content:=NEW.caption; dest:=NEW.id; k:='mention'; owner_id:=actor;
  ELSE
    content:=NEW.caption; dest:=NEW.id; k:='story_mention'; owner_id:=actor;
    IF NEW.expires_at<=now() THEN RETURN NEW; END IF;
  END IF;
  IF content IS NULL OR actor IS NULL OR owner_id IS NULL THEN RETURN NEW; END IF;
  FOR recipient IN
    SELECT DISTINCT p.id FROM regexp_matches(left(content,10000),'(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]{3,24})(?![a-zA-Z0-9_])','g') AS m
      JOIN public.profiles p ON lower(p.username)=lower(m[1])
    WHERE p.id<>actor
      AND NOT EXISTS (SELECT 1 FROM public.blocks b WHERE (b.blocker_id=p.id AND b.blocked_id IN(actor,owner_id)) OR (b.blocked_id=p.id AND b.blocker_id IN(actor,owner_id)))
      AND EXISTS (SELECT 1 FROM public.profiles ow WHERE ow.id=owner_id AND (p.id=ow.id OR NOT ow.is_private OR EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id=p.id AND f.following_id=owner_id AND f.status='accepted'))
        AND (k<>'story_mention' OR p.id=ow.id OR ow.story_audience='everyone' OR EXISTS(SELECT 1 FROM public.follows f WHERE f.follower_id=p.id AND f.following_id=owner_id AND f.status='accepted')))
    LIMIT 25
  LOOP
    INSERT INTO public.notifications(user_id,actor_id,kind,target_id) VALUES(recipient,actor,k,dest) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.vibra_notify_mentions_v45() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER vibra_mentions_on_posts_v45 AFTER INSERT OR UPDATE OF caption ON public.posts FOR EACH ROW EXECUTE FUNCTION public.vibra_notify_mentions_v45();
CREATE TRIGGER vibra_mentions_on_comments_v45 AFTER INSERT ON public.comments FOR EACH ROW EXECUTE FUNCTION public.vibra_notify_mentions_v45();
CREATE TRIGGER vibra_mentions_on_stories_v45 AFTER INSERT OR UPDATE OF caption ON public.stories FOR EACH ROW EXECUTE FUNCTION public.vibra_notify_mentions_v45();

CREATE OR REPLACE FUNCTION public.vibra_notify_story_like_v45() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
 SELECT user_id INTO owner_id FROM public.stories WHERE id=NEW.story_id AND expires_at>now();
 IF owner_id IS NOT NULL AND owner_id<>NEW.user_id AND NOT EXISTS(SELECT 1 FROM public.blocks b WHERE (b.blocker_id=owner_id AND b.blocked_id=NEW.user_id) OR (b.blocker_id=NEW.user_id AND b.blocked_id=owner_id)) THEN
  INSERT INTO public.notifications(user_id,actor_id,kind,target_id) VALUES(owner_id,NEW.user_id,'story_like',NEW.story_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.vibra_notify_story_like_v45() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER vibra_story_like_notify_v45 AFTER INSERT ON public.story_likes FOR EACH ROW EXECUTE FUNCTION public.vibra_notify_story_like_v45();

-- No device contacts, emails, or phone numbers are read. Only an accepted
-- follow establishes the connection to a new public account.
CREATE OR REPLACE FUNCTION public.vibra_notify_friend_joined_v45() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate uuid; connector uuid;
BEGIN
 IF NEW.status<>'accepted' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN IF OLD.status='accepted' THEN RETURN NEW; END IF; END IF;
 FOR candidate,connector IN SELECT * FROM (VALUES (NEW.follower_id,NEW.following_id),(NEW.following_id,NEW.follower_id)) AS links(candidate,connector)
 LOOP
  IF EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=candidate AND NOT p.is_private AND p.created_at>now()-interval '7 days') THEN
   INSERT INTO public.notifications(user_id,actor_id,kind,target_id)
   SELECT DISTINCT f.follower_id,candidate,'friend_joined',candidate
   FROM public.follows f
   WHERE f.following_id=connector AND f.status='accepted' AND f.follower_id NOT IN(candidate,connector)
     -- Do not disclose private connection lists or suggest already connected accounts.
     AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=connector AND NOT p.is_private)
     AND NOT EXISTS(SELECT 1 FROM public.follows r WHERE r.follower_id=f.follower_id AND r.following_id=candidate)
     AND NOT EXISTS(SELECT 1 FROM public.blocks b WHERE (b.blocker_id=f.follower_id AND b.blocked_id IN(candidate,connector)) OR (b.blocked_id=f.follower_id AND b.blocker_id IN(candidate,connector)))
   LIMIT 50 ON CONFLICT DO NOTHING;
  END IF;
 END LOOP;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.vibra_notify_friend_joined_v45() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER vibra_friend_joined_notify_v45 AFTER INSERT OR UPDATE OF status ON public.follows FOR EACH ROW EXECUTE FUNCTION public.vibra_notify_friend_joined_v45();

CREATE OR REPLACE FUNCTION public.vibra_enqueue_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.push_preferences%rowtype;
BEGIN
 IF NEW.user_id IS NULL OR NEW.actor_id=NEW.user_id THEN RETURN NEW; END IF;
 SELECT * INTO p FROM public.push_preferences WHERE user_id=NEW.user_id;
 IF FOUND AND (NOT p.enabled OR (NEW.kind='message' AND NOT p.messages) OR (NEW.kind='like' AND NOT p.likes) OR (NEW.kind='comment' AND NOT p.comments) OR (NEW.kind IN ('follow','follow_request','follow_accept') AND NOT p.follows) OR (NEW.kind IN ('mention','story_mention') AND NOT p.mentions) OR (NEW.kind='story_like' AND NOT p.stories) OR (NEW.kind='friend_joined' AND NOT p.suggestions)) THEN RETURN NEW; END IF;
 INSERT INTO public.push_dispatch_queue(notification_id,user_id,kind) VALUES(NEW.id,NEW.user_id,NEW.kind) ON CONFLICT DO NOTHING;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.vibra_enqueue_push() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
