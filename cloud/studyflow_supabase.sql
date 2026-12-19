-- StudyFlow / Supabase trial. Paste this entire file into Supabase SQL Editor.
-- Uses existing auth.users.id UUID and auth.uid(); never replaces auth objects.
-- Separate from CloudBase SQL: Supabase requires native UUID ownership.
-- Safe to re-run in the same Supabase project. Only StudyFlow objects are changed.
BEGIN;
DO $supabase$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
   WHERE attrelid=pg_catalog.to_regclass('auth.users') AND attname='id'
   AND atttypid='uuid'::regtype AND NOT attisdropped) THEN
   RAISE EXCEPTION 'Supabase auth.users.id must be UUID; use a Supabase project SQL Editor';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
   WHERE attrelid=pg_catalog.to_regclass('public.studyflow_snapshots')
   AND attname='user_id' AND atttypid<>'uuid'::regtype AND NOT attisdropped) THEN
   RAISE EXCEPTION 'Existing StudyFlow snapshots use a different owner type; use a separate Supabase trial project';
 END IF;
END $supabase$;

CREATE TABLE IF NOT EXISTS public.studyflow_snapshots (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 payload jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.studyflow_snapshot_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studyflow_history_user_recent_idx
 ON public.studyflow_snapshot_history(user_id,created_at DESC,id DESC);

ALTER TABLE public.studyflow_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_snapshot_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studyflow_snapshots,public.studyflow_snapshot_history FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.studyflow_snapshots TO authenticated;
GRANT SELECT ON public.studyflow_snapshot_history TO authenticated;

DROP POLICY IF EXISTS studyflow_select_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_insert_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_update_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_delete_own ON public.studyflow_snapshots;
CREATE POLICY studyflow_select_own ON public.studyflow_snapshots
 FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY studyflow_insert_own ON public.studyflow_snapshots
 FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid());
CREATE POLICY studyflow_update_own ON public.studyflow_snapshots
 FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY studyflow_delete_own ON public.studyflow_snapshots
 FOR DELETE TO authenticated USING (user_id=auth.uid());
DROP POLICY IF EXISTS studyflow_history_select_own ON public.studyflow_snapshot_history;
CREATE POLICY studyflow_history_select_own ON public.studyflow_snapshot_history
 FOR SELECT TO authenticated USING (user_id=auth.uid());

-- PATCH ... WHERE user_id = uid AND updated_at = observed is the atomic CAS.
-- Always return the new timestamp; timestamps are server-owned and monotonic.
CREATE OR REPLACE FUNCTION public.studyflow_snapshot_revision()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   NEW.updated_at:=greatest(clock_timestamp(),OLD.updated_at+interval '1 microsecond');
 ELSE NEW.updated_at:=clock_timestamp(); END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.studyflow_snapshot_revision() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS studyflow_snapshot_revision ON public.studyflow_snapshots;
CREATE TRIGGER studyflow_snapshot_revision BEFORE INSERT OR UPDATE ON public.studyflow_snapshots
 FOR EACH ROW EXECUTE FUNCTION public.studyflow_snapshot_revision();

-- History insertion and pruning share the snapshot write's transaction.
-- The row is already checked by snapshot RLS; no client-supplied history owner.
CREATE OR REPLACE FUNCTION public.studyflow_record_snapshot_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 INSERT INTO public.studyflow_snapshot_history(user_id,payload) VALUES(NEW.user_id,NEW.payload);
 DELETE FROM public.studyflow_snapshot_history WHERE user_id=NEW.user_id AND id NOT IN (
   SELECT id FROM public.studyflow_snapshot_history WHERE user_id=NEW.user_id ORDER BY id DESC LIMIT 30
 );
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.studyflow_record_snapshot_history() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS studyflow_snapshot_history_insert ON public.studyflow_snapshots;
CREATE TRIGGER studyflow_snapshot_history_insert AFTER INSERT OR UPDATE ON public.studyflow_snapshots
 FOR EACH ROW EXECUTE FUNCTION public.studyflow_record_snapshot_history();

-- Square SQL below is copied from cloud/studyflow_square.sql, unchanged from
-- its DO block through RPC grants. tests/supabase-schema.mjs checks this parity.
-- It derives owner types from existing auth.users.id (UUID here), trusts auth.uid(),
-- and grants RPC execution only to authenticated; no square table is REST-readable.
DO $schema$
DECLARE user_id_type text;
BEGIN
 SELECT pg_catalog.format_type(a.atttypid,a.atttypmod) INTO user_id_type
 FROM pg_catalog.pg_attribute a
 WHERE a.attrelid=pg_catalog.to_regclass('auth.users') AND a.attname='id' AND NOT a.attisdropped;
 IF user_id_type IS NULL THEN RAISE EXCEPTION 'Missing auth.users.id; select the CloudBase authentication database first'; END IF;
 EXECUTE pg_catalog.format($tables$
CREATE TABLE IF NOT EXISTS public.studyflow_square_posts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id %1$s NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('progress','checkin')),
 body text NOT NULL CHECK(char_length(body)<=600),
 nickname text NOT NULL CHECK(char_length(nickname) BETWEEN 1 AND 24),
 avatar text NOT NULL DEFAULT '' CHECK(char_length(avatar)<=120000),
 metrics jsonb NOT NULL DEFAULT '{}',
 checkin_day date,
 status text NOT NULL DEFAULT 'published' CHECK(status IN ('published','hidden','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,request_id), UNIQUE(user_id,checkin_day),
 CHECK((kind='checkin')=(checkin_day IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS sf_square_feed ON public.studyflow_square_posts(status,id DESC);
CREATE INDEX IF NOT EXISTS sf_square_author ON public.studyflow_square_posts(user_id,id DESC);
CREATE TABLE IF NOT EXISTS public.studyflow_square_comments (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 post_id bigint NOT NULL REFERENCES public.studyflow_square_posts(id) ON DELETE CASCADE,
 user_id %1$s NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 body text NOT NULL CHECK(char_length(body)<=200),
 nickname text NOT NULL CHECK(char_length(nickname) BETWEEN 1 AND 24),
 avatar text NOT NULL DEFAULT '' CHECK(char_length(avatar)<=120000),
 status text NOT NULL DEFAULT 'published' CHECK(status IN ('published','hidden','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,request_id)
);
CREATE INDEX IF NOT EXISTS sf_square_comments ON public.studyflow_square_comments(post_id,id DESC);
CREATE INDEX IF NOT EXISTS sf_square_comments_author ON public.studyflow_square_comments(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.studyflow_square_likes (
 post_id bigint NOT NULL REFERENCES public.studyflow_square_posts(id) ON DELETE CASCADE,
 user_id %1$s NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(post_id,user_id)
);
CREATE TABLE IF NOT EXISTS public.studyflow_square_blocks (
 user_id %1$s NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 blocked_id %1$s NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,blocked_id), CHECK(user_id<>blocked_id)
);
CREATE TABLE IF NOT EXISTS public.studyflow_square_reports (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id %1$s NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 post_id bigint REFERENCES public.studyflow_square_posts(id) ON DELETE CASCADE,
 comment_id bigint REFERENCES public.studyflow_square_comments(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK(reason IN ('广告骚扰','不当内容','泄露隐私','其他')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','resolved','dismissed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((post_id IS NOT NULL)<>(comment_id IS NOT NULL)), UNIQUE(user_id,post_id), UNIQUE(user_id,comment_id)
);
$tables$,user_id_type);
END $schema$;
-- No direct table REST access. One narrowly scoped RPC checks JWT role + UID.
-- CloudBase may route RPC even without EXECUTE privileges: body checks are required.
ALTER TABLE public.studyflow_square_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studyflow_square_posts,public.studyflow_square_comments,
 public.studyflow_square_likes,public.studyflow_square_blocks,public.studyflow_square_reports FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.studyflow_square(p_action text,p_input jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 v_uid auth.users.id%TYPE; v_day date:=(now() AT TIME ZONE 'Asia/Shanghai')::date;
 v_id bigint; v_post bigint; v_before bigint; v_author auth.users.id%TYPE; v_kind text; v_body text;
 v_nick text; v_avatar text; v_metrics jsonb; v_request uuid; v_reason text;
 v_items jsonb; v_more boolean; v_checked boolean; v_total integer; v_streak integer:=0; v_cursor date;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
   RAISE EXCEPTION '请先登录学习账号' USING ERRCODE='42501';
 END IF;
 SELECT id INTO v_uid FROM auth.users WHERE id::text=auth.uid()::text;
 IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录学习账号' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_input IS NULL OR jsonb_typeof(p_input)<>'object' OR octet_length(p_input::text)>200000 THEN
   RAISE EXCEPTION '广场请求无效';
 END IF;
 IF p_input ? 'before' THEN
   IF coalesce(p_input->>'before','') !~ '^[1-9][0-9]{0,17}$' THEN RAISE EXCEPTION '分页编号无效'; END IF;
   v_before:=(p_input->>'before')::bigint;
 END IF;
 IF p_action NOT IN ('feed','comments','blocked') THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('studyflow-square:'||v_uid,0));
 END IF;
 IF p_action IN ('publish','comment') THEN
   v_body:=btrim(coalesce(p_input->>'body','')); v_nick:=btrim(coalesce(p_input->>'nickname',''));
   v_avatar:=coalesce(p_input->>'avatar','');
   IF char_length(v_body)<1 OR char_length(v_body)>(CASE WHEN p_action='publish' THEN 600 ELSE 200 END) OR
      char_length(v_nick) NOT BETWEEN 1 AND 24 OR v_nick ~ '[[:cntrl:]]' OR v_body ~ chr(0+1) THEN
     RAISE EXCEPTION '请检查正文和公开昵称的长度';
   END IF;
   IF char_length(v_avatar)>120000 OR (v_avatar<>'' AND v_avatar !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$') THEN
     RAISE EXCEPTION '公开头像无效';
   END IF;
   IF coalesce(p_input->>'requestId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN
     RAISE EXCEPTION '发布请求编号无效';
   END IF;
   v_request:=(p_input->>'requestId')::uuid;
 END IF;
 IF p_action='publish' THEN
   SELECT id INTO v_id FROM public.studyflow_square_posts WHERE user_id=v_uid AND request_id=v_request;
   IF FOUND THEN
     IF EXISTS(SELECT 1 FROM public.studyflow_square_posts WHERE id=v_id AND status<>'deleted'
       AND (body IS DISTINCT FROM v_body OR nickname IS DISTINCT FROM v_nick OR avatar IS DISTINCT FROM v_avatar
       OR kind IS DISTINCT FROM p_input->>'kind' OR metrics IS DISTINCT FROM coalesce(p_input->'metrics','{}'))) THEN
       RAISE EXCEPTION '这次发布已成功，修改内容前请关闭窗口并刷新确认';
     END IF;
     RETURN jsonb_build_object('ok',true,'id',v_id::text,'alreadyPublished',true);
   END IF;
   v_kind:=p_input->>'kind';
   IF v_kind IS NULL OR v_kind NOT IN ('progress','checkin') THEN RAISE EXCEPTION '动态类型无效'; END IF;
   IF v_kind='checkin' THEN
     SELECT id INTO v_id FROM public.studyflow_square_posts WHERE user_id=v_uid AND checkin_day=v_day;
     IF FOUND THEN RETURN jsonb_build_object('ok',true,'id',v_id::text,'alreadyChecked',true); END IF;
   END IF;
   IF (SELECT count(*) FROM public.studyflow_square_posts WHERE user_id=v_uid AND created_at>=now()-interval '1 minute')>=2 OR
      (SELECT count(*) FROM public.studyflow_square_posts WHERE user_id=v_uid AND (created_at AT TIME ZONE 'Asia/Shanghai')::date=v_day)>=10 THEN
     RAISE EXCEPTION '发布较频繁，请稍后再试（每天最多 10 条）';
   END IF;
   v_metrics:=coalesce(p_input->'metrics','{}');
   IF jsonb_typeof(v_metrics)<>'object' OR v_metrics-ARRAY['minutes','completed']<>'{}'::jsonb THEN RAISE EXCEPTION '分享数据字段无效'; END IF;
   IF v_metrics ? 'minutes' THEN
     IF jsonb_typeof(v_metrics->'minutes')<>'number' OR (v_metrics->>'minutes') !~ '^[0-9]{1,4}$' OR (v_metrics->>'minutes')::int>1440 THEN RAISE EXCEPTION '专注分钟数无效'; END IF;
   END IF;
   IF v_metrics ? 'completed' THEN
     IF jsonb_typeof(v_metrics->'completed')<>'number' OR (v_metrics->>'completed') !~ '^[0-9]{1,4}$' THEN RAISE EXCEPTION '完成任务数无效'; END IF;
   END IF;
   INSERT INTO public.studyflow_square_posts(user_id,request_id,kind,body,nickname,avatar,metrics,checkin_day)
   VALUES(v_uid,v_request,v_kind,v_body,v_nick,v_avatar,v_metrics,CASE WHEN v_kind='checkin' THEN v_day END) RETURNING id INTO v_id;
   RETURN jsonb_build_object('ok',true,'id',v_id::text);
 ELSIF p_action='feed' THEN
   IF coalesce(p_input->>'filter','all') NOT IN ('all','checkin','mine') THEN RAISE EXCEPTION '动态筛选无效'; END IF;
   SELECT coalesce(jsonb_agg(item ORDER BY id DESC),'[]') INTO v_items FROM (
     SELECT p.id,jsonb_build_object('id',p.id::text,'userId',p.user_id::text,'nickname',p.nickname,'avatar',p.avatar,
       'kind',p.kind,'body',p.body,'metrics',p.metrics,'day',p.checkin_day,'createdAt',p.created_at,'status',p.status,
       'likes',(SELECT count(*) FROM public.studyflow_square_likes l WHERE l.post_id=p.id),
       'liked',EXISTS(SELECT 1 FROM public.studyflow_square_likes l WHERE l.post_id=p.id AND l.user_id=v_uid),
       'comments',(SELECT count(*) FROM public.studyflow_square_comments c WHERE c.post_id=p.id AND c.status='published'
         AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_blocks b WHERE (b.user_id=v_uid AND b.blocked_id=c.user_id) OR (b.user_id=c.user_id AND b.blocked_id=v_uid))
         AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_reports r WHERE r.user_id=v_uid AND r.comment_id=c.id))) item
     FROM public.studyflow_square_posts p
     WHERE (v_before IS NULL OR p.id<v_before) AND
       ((p_input->>'filter'='mine' AND p.user_id=v_uid AND p.status<>'deleted') OR
        (coalesce(p_input->>'filter','all')<>'mine' AND p.status='published'
         AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_blocks b WHERE (b.user_id=v_uid AND b.blocked_id=p.user_id) OR (b.user_id=p.user_id AND b.blocked_id=v_uid))
         AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_reports r WHERE r.user_id=v_uid AND r.post_id=p.id)))
       AND (coalesce(p_input->>'filter','all')<>'checkin' OR p.kind='checkin')
     ORDER BY p.id DESC LIMIT 21) q;
   v_more:=jsonb_array_length(v_items)>20; IF v_more THEN v_items:=v_items-20; END IF;
   SELECT EXISTS(SELECT 1 FROM public.studyflow_square_posts WHERE user_id=v_uid AND checkin_day=v_day),
     count(*) FILTER(WHERE checkin_day IS NOT NULL) INTO v_checked,v_total FROM public.studyflow_square_posts WHERE user_id=v_uid;
   v_cursor:=CASE WHEN v_checked THEN v_day ELSE v_day-1 END;
   WHILE EXISTS(SELECT 1 FROM public.studyflow_square_posts WHERE user_id=v_uid AND checkin_day=v_cursor) LOOP
     v_streak:=v_streak+1; v_cursor:=v_cursor-1;
   END LOOP;
   RETURN jsonb_build_object('ok',true,'items',v_items,'hasMore',v_more,'next',CASE WHEN v_more THEN v_items->19->>'id' END,
     'today',v_day,'checked',v_checked,'totalDays',v_total,'streak',v_streak);
 ELSIF p_action='blocked' THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('userId',b.blocked_id::text,'nickname',coalesce((SELECT p.nickname FROM public.studyflow_square_posts p WHERE p.user_id=b.blocked_id ORDER BY p.id DESC LIMIT 1),'学习同学'))),'[]')
   INTO v_items FROM public.studyflow_square_blocks b WHERE b.user_id=v_uid;
   RETURN jsonb_build_object('ok',true,'items',v_items);
 ELSIF p_action='block' THEN
   v_author:=p_input->>'userId';
   IF v_author IS NULL OR v_author=v_uid OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=v_author) OR jsonb_typeof(p_input->'blocked') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION '屏蔽对象无效'; END IF;
   IF (p_input->>'blocked')::boolean THEN
     IF (SELECT count(*) FROM public.studyflow_square_blocks WHERE user_id=v_uid)>=500 THEN RAISE EXCEPTION '屏蔽列表已满，请先解除部分屏蔽'; END IF;
     INSERT INTO public.studyflow_square_blocks(user_id,blocked_id) VALUES(v_uid,v_author) ON CONFLICT DO NOTHING;
   ELSE DELETE FROM public.studyflow_square_blocks WHERE user_id=v_uid AND blocked_id=v_author; END IF;
   RETURN jsonb_build_object('ok',true);
 END IF;
 -- All remaining actions target a post or comment. Resolve its owner server-side.
 IF p_action IN ('like','comments','comment') THEN
   IF coalesce(p_input->>'postId','') !~ '^[1-9][0-9]{0,17}$' THEN RAISE EXCEPTION '动态编号无效'; END IF;
   v_post:=(p_input->>'postId')::bigint;
 ELSIF p_action IN ('delete','report') THEN
   IF coalesce(p_input->>'id','') !~ '^[1-9][0-9]{0,17}$' OR coalesce(p_input->>'target','') NOT IN ('post','comment') THEN RAISE EXCEPTION '内容编号无效'; END IF;
   v_id:=(p_input->>'id')::bigint;
   IF p_input->>'target'='comment' THEN
     SELECT post_id,user_id INTO v_post,v_author FROM public.studyflow_square_comments WHERE id=v_id AND status<>'deleted';
   ELSE SELECT id,user_id INTO v_post,v_author FROM public.studyflow_square_posts WHERE id=v_id AND status<>'deleted'; END IF;
   IF v_post IS NULL THEN RAISE EXCEPTION '该内容不存在或已删除'; END IF;
   IF p_action='delete' THEN
     IF v_author<>v_uid THEN RAISE EXCEPTION '只能删除自己发布的内容' USING ERRCODE='42501'; END IF;
     IF p_input->>'target'='comment' THEN
       UPDATE public.studyflow_square_comments SET status='deleted',body='',avatar='',nickname='已删除' WHERE id=v_id;
     ELSE
       UPDATE public.studyflow_square_posts SET status='deleted',body='',avatar='',nickname='已删除',metrics='{}' WHERE id=v_id;
       UPDATE public.studyflow_square_comments SET status='deleted',body='',avatar='',nickname='已删除' WHERE post_id=v_id;
       DELETE FROM public.studyflow_square_likes WHERE post_id=v_id;
     END IF;
     RETURN jsonb_build_object('ok',true);
   END IF;
 ELSE RAISE EXCEPTION '不支持的广场操作'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.studyflow_square_posts p WHERE p.id=v_post AND p.status='published'
   AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_blocks b WHERE (b.user_id=v_uid AND b.blocked_id=p.user_id) OR (b.user_id=p.user_id AND b.blocked_id=v_uid))
   AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_reports r WHERE r.user_id=v_uid AND r.post_id=p.id)) THEN
   RAISE EXCEPTION '该动态已不可访问';
 END IF;
 IF p_action='like' THEN
   IF jsonb_typeof(p_input->'liked') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION '鼓励状态无效'; END IF;
   IF (p_input->>'liked')::boolean THEN INSERT INTO public.studyflow_square_likes(post_id,user_id) VALUES(v_post,v_uid) ON CONFLICT DO NOTHING;
   ELSE DELETE FROM public.studyflow_square_likes WHERE post_id=v_post AND user_id=v_uid; END IF;
   RETURN jsonb_build_object('ok',true,'liked',(p_input->>'liked')::boolean,'likes',(SELECT count(*) FROM public.studyflow_square_likes WHERE post_id=v_post));
 ELSIF p_action='comment' THEN
   SELECT id INTO v_id FROM public.studyflow_square_comments WHERE user_id=v_uid AND request_id=v_request;
   IF FOUND THEN
     IF EXISTS(SELECT 1 FROM public.studyflow_square_comments WHERE id=v_id AND (post_id<>v_post OR (status<>'deleted' AND body<>v_body))) THEN
       RAISE EXCEPTION '这条评论已发布，请刷新后核对';
     END IF;
     RETURN jsonb_build_object('ok',true,'id',v_id::text);
   END IF;
   IF (SELECT count(*) FROM public.studyflow_square_comments WHERE user_id=v_uid AND created_at>now()-interval '1 hour')>=20 OR
      EXISTS(SELECT 1 FROM public.studyflow_square_comments WHERE user_id=v_uid AND created_at>now()-interval '5 seconds') THEN RAISE EXCEPTION '评论较频繁，请稍后再试'; END IF;
   INSERT INTO public.studyflow_square_comments(post_id,user_id,request_id,body,nickname,avatar) VALUES(v_post,v_uid,v_request,v_body,v_nick,v_avatar) RETURNING id INTO v_id;
   RETURN jsonb_build_object('ok',true,'id',v_id::text);
 ELSIF p_action='comments' THEN
   SELECT coalesce(jsonb_agg(item ORDER BY id DESC),'[]') INTO v_items FROM (
     SELECT c.id,jsonb_build_object('id',c.id::text,'userId',c.user_id::text,'nickname',c.nickname,'avatar',c.avatar,'body',c.body,'createdAt',c.created_at) item
     FROM public.studyflow_square_comments c WHERE c.post_id=v_post AND c.status='published' AND (v_before IS NULL OR c.id<v_before)
       AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_blocks b WHERE (b.user_id=v_uid AND b.blocked_id=c.user_id) OR (b.user_id=c.user_id AND b.blocked_id=v_uid))
       AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_reports r WHERE r.user_id=v_uid AND r.comment_id=c.id)
     ORDER BY c.id DESC LIMIT 21) q;
   v_more:=jsonb_array_length(v_items)>20; IF v_more THEN v_items:=v_items-20; END IF;
   RETURN jsonb_build_object('ok',true,'items',v_items,'hasMore',v_more,'next',CASE WHEN v_more THEN v_items->19->>'id' END);
 ELSIF p_action='report' THEN
   v_reason:=p_input->>'reason';
   IF v_reason IS NULL OR v_reason NOT IN ('广告骚扰','不当内容','泄露隐私','其他') THEN RAISE EXCEPTION '举报原因无效'; END IF;
   IF v_author=v_uid THEN RAISE EXCEPTION '自己的内容可直接删除'; END IF;
   IF p_input->>'target'='comment' AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_comments WHERE id=v_id AND status='published') THEN RAISE EXCEPTION '评论已不可访问'; END IF;
   IF (SELECT count(*) FROM public.studyflow_square_reports WHERE user_id=v_uid AND created_at>now()-interval '1 day')>=30 THEN RAISE EXCEPTION '举报较频繁，请稍后再试'; END IF;
   INSERT INTO public.studyflow_square_reports(user_id,post_id,comment_id,reason)
   VALUES(v_uid,CASE WHEN p_input->>'target'='post' THEN v_id END,CASE WHEN p_input->>'target'='comment' THEN v_id END,v_reason) ON CONFLICT DO NOTHING;
   RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION '不支持的广场操作';
END;
$$;
REVOKE ALL ON FUNCTION public.studyflow_square(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.studyflow_square(text,jsonb) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
