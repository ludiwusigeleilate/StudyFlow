-- Standalone PostgreSQL 15+. Run as the dedicated StudyFlow database owner.
-- No Supabase/CloudBase auth schema, extensions or global roles required.
-- Keep PostgreSQL private. Only the server process may connect as this owner.
BEGIN;
CREATE TABLE IF NOT EXISTS public.studyflow_server_users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL CHECK(char_length(email)<=250),
 password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.studyflow_server_sessions (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 refresh_hash text UNIQUE NOT NULL, scope text NOT NULL CHECK(scope IN ('normal','recovery')),
 expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS sf_server_sessions_user ON public.studyflow_server_sessions(user_id);
CREATE TABLE IF NOT EXISTS public.studyflow_server_recovery (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE OR REPLACE FUNCTION public.studyflow_uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('studyflow.user_id',true),'')::uuid
$$;
CREATE OR REPLACE FUNCTION public.studyflow_role() RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN public.studyflow_uid() IS NOT NULL THEN 'authenticated'::text END
$$;
REVOKE ALL ON FUNCTION public.studyflow_uid(),public.studyflow_role() FROM PUBLIC;
REVOKE ALL ON public.studyflow_server_users,public.studyflow_server_sessions,public.studyflow_server_recovery FROM PUBLIC;
CREATE TABLE IF NOT EXISTS public.studyflow_snapshots (
 user_id uuid PRIMARY KEY REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 payload jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.studyflow_snapshot_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studyflow_history_user_recent_idx
 ON public.studyflow_snapshot_history(user_id,created_at DESC,id DESC);

-- Additive durable plan and tool metadata; existing snapshots/history stay intact.
CREATE TABLE IF NOT EXISTS public.studyflow_plan_revisions (
 user_id uuid NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 version bigint NOT NULL CHECK(version>0), content jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(user_id,version)
);
CREATE TABLE IF NOT EXISTS public.studyflow_agent_tool_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 idempotency_key text NOT NULL CHECK(idempotency_key ~ '^[a-zA-Z0-9_-]{1,100}$'),
 request_id text NOT NULL CHECK(request_id ~ '^[a-zA-Z0-9_-]{1,100}$'),
 name text NOT NULL, status text NOT NULL CHECK(status IN ('success','failed')),
 occurred_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS studyflow_tool_runs_user_recent ON public.studyflow_agent_tool_runs(user_id,id DESC);
ALTER TABLE public.studyflow_agent_tool_runs ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'assistant' CHECK(source IN ('assistant','user_confirmed'));
ALTER TABLE public.studyflow_agent_tool_runs ADD COLUMN IF NOT EXISTS reason_code text CHECK(reason_code IN ('SCOPE_UNAVAILABLE','INVALID_ARGUMENT','EXECUTION_FAILED','SAVE_FAILED'));
ALTER TABLE public.studyflow_plan_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_agent_tool_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studyflow_plan_revisions,public.studyflow_agent_tool_runs FROM PUBLIC;

ALTER TABLE public.studyflow_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_snapshot_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studyflow_snapshots,public.studyflow_snapshot_history FROM PUBLIC;
DROP POLICY IF EXISTS studyflow_select_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_insert_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_update_own ON public.studyflow_snapshots;
DROP POLICY IF EXISTS studyflow_delete_own ON public.studyflow_snapshots;




DROP POLICY IF EXISTS studyflow_history_select_own ON public.studyflow_snapshot_history;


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
REVOKE ALL ON FUNCTION public.studyflow_snapshot_revision() FROM PUBLIC;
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
REVOKE ALL ON FUNCTION public.studyflow_record_snapshot_history() FROM PUBLIC;
DROP TRIGGER IF EXISTS studyflow_snapshot_history_insert ON public.studyflow_snapshots;
CREATE TRIGGER studyflow_snapshot_history_insert AFTER INSERT OR UPDATE ON public.studyflow_snapshots
 FOR EACH ROW EXECUTE FUNCTION public.studyflow_record_snapshot_history();


DO $schema$
DECLARE user_id_type text;
BEGIN
 SELECT pg_catalog.format_type(a.atttypid,a.atttypmod) INTO user_id_type
 FROM pg_catalog.pg_attribute a
 WHERE a.attrelid=pg_catalog.to_regclass('public.studyflow_server_users') AND a.attname='id' AND NOT a.attisdropped;
 IF user_id_type IS NULL THEN RAISE EXCEPTION 'Missing StudyFlow users table; run the full server migration as its database owner'; END IF;
 EXECUTE pg_catalog.format($tables$
CREATE TABLE IF NOT EXISTS public.studyflow_square_posts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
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
ALTER TABLE public.studyflow_square_posts ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','friends','selected'));
CREATE INDEX IF NOT EXISTS sf_square_feed ON public.studyflow_square_posts(status,id DESC);
CREATE INDEX IF NOT EXISTS sf_square_author ON public.studyflow_square_posts(user_id,id DESC);
CREATE TABLE IF NOT EXISTS public.studyflow_square_profiles (
 user_id %1$s PRIMARY KEY REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 friend_code text NOT NULL UNIQUE CHECK(friend_code ~ '^[A-F0-9]{8}$'),
 nickname text NOT NULL CHECK(char_length(nickname) BETWEEN 1 AND 24),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.studyflow_square_friendships (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 requester_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 recipient_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(requester_id,recipient_id), CHECK(requester_id<>recipient_id)
);
CREATE INDEX IF NOT EXISTS sf_square_friend_requests ON public.studyflow_square_friendships(recipient_id,status,id DESC);
CREATE TABLE IF NOT EXISTS public.studyflow_square_audience (
 post_id bigint NOT NULL REFERENCES public.studyflow_square_posts(id) ON DELETE CASCADE,
 friend_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 PRIMARY KEY(post_id,friend_id)
);
CREATE TABLE IF NOT EXISTS public.studyflow_square_comments (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 post_id bigint NOT NULL REFERENCES public.studyflow_square_posts(id) ON DELETE CASCADE,
 user_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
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
 user_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(post_id,user_id)
);
CREATE TABLE IF NOT EXISTS public.studyflow_square_blocks (
 user_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 blocked_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,blocked_id), CHECK(user_id<>blocked_id)
);
CREATE TABLE IF NOT EXISTS public.studyflow_square_reports (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id %1$s NOT NULL REFERENCES public.studyflow_server_users(id) ON DELETE CASCADE,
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
-- The backend sets this transaction-local identity only after checking its own session.
ALTER TABLE public.studyflow_square_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyflow_square_audience ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studyflow_square_posts,public.studyflow_square_comments,
 public.studyflow_square_likes,public.studyflow_square_blocks,public.studyflow_square_reports,
 public.studyflow_square_profiles,public.studyflow_square_friendships,public.studyflow_square_audience FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.studyflow_square(p_action text,p_input jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 v_uid public.studyflow_server_users.id%TYPE; v_day date:=(now() AT TIME ZONE 'Asia/Shanghai')::date;
 v_id bigint; v_post bigint; v_before bigint; v_author public.studyflow_server_users.id%TYPE; v_kind text; v_body text;
 v_nick text; v_avatar text; v_metrics jsonb; v_request uuid; v_reason text; v_friend public.studyflow_server_users.id%TYPE;
 v_visibility text; v_friend_ids jsonb; v_code text; v_friend_count integer; v_pending_count integer; v_friend_request bigint;
 v_items jsonb; v_more boolean; v_checked boolean; v_total integer; v_streak integer:=0; v_cursor date;
BEGIN
 IF public.studyflow_role() IS DISTINCT FROM 'authenticated' OR public.studyflow_uid() IS NULL THEN
   RAISE EXCEPTION '请先登录学习账号' USING ERRCODE='42501';
 END IF;
 SELECT id INTO v_uid FROM public.studyflow_server_users WHERE id::text=public.studyflow_uid()::text;
 IF v_uid IS NULL THEN RAISE EXCEPTION '请先登录学习账号' USING ERRCODE='42501'; END IF;
 IF p_action IS NULL OR p_input IS NULL OR jsonb_typeof(p_input)<>'object' OR octet_length(p_input::text)>200000 THEN
   RAISE EXCEPTION '广场请求无效';
 END IF;
 IF p_input ? 'before' THEN
   IF coalesce(p_input->>'before','') !~ '^[1-9][0-9]{0,17}$' THEN RAISE EXCEPTION '分页编号无效'; END IF;
   v_before:=(p_input->>'before')::bigint;
 END IF;
 IF p_action NOT IN ('feed','comments','blocked','friends','find_friend') THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('studyflow-square:'||v_uid,0));
 END IF;
 IF p_action='profile' THEN
   v_nick:=left(btrim(coalesce(p_input->>'nickname','学习同学')),24); IF v_nick='' THEN v_nick:='学习同学'; END IF;
   v_code:=upper(left(replace(v_uid::text,'-',''),8));
   INSERT INTO public.studyflow_square_profiles(user_id,friend_code,nickname) VALUES(v_uid,v_code,v_nick)
   ON CONFLICT(user_id) DO UPDATE SET nickname=EXCLUDED.nickname,updated_at=now() RETURNING friend_code INTO v_code;
   SELECT count(*)::int INTO v_friend_count FROM public.studyflow_square_friendships WHERE status='accepted' AND (requester_id=v_uid OR recipient_id=v_uid);
   SELECT count(*)::int INTO v_pending_count FROM public.studyflow_square_friendships WHERE recipient_id=v_uid AND status='pending';
   RETURN jsonb_build_object('ok',true,'friendCode',v_code,'friendCount',v_friend_count,'pendingCount',v_pending_count);
 ELSIF p_action='find_friend' THEN
   v_code:=upper(btrim(coalesce(p_input->>'friendCode','')));
   IF v_code !~ '^[A-F0-9]{8}$' THEN RAISE EXCEPTION '好友码需要8位英文字母或数字'; END IF;
   SELECT p.user_id INTO v_friend FROM public.studyflow_square_profiles p WHERE p.friend_code=v_code AND p.user_id<>v_uid;
   IF v_friend IS NULL THEN RETURN jsonb_build_object('ok',true,'found',false); END IF;
   RETURN jsonb_build_object('ok',true,'found',true,'userId',v_friend::text,'nickname',(SELECT nickname FROM public.studyflow_square_profiles WHERE user_id=v_friend),'friendCode',v_code);
 ELSIF p_action='friends' THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('userId',f.user_id::text,'nickname',f.nickname,'friendCode',f.friend_code) ORDER BY f.nickname),'[]') INTO v_items
   FROM (SELECT CASE WHEN requester_id=v_uid THEN recipient_id ELSE requester_id END user_id FROM public.studyflow_square_friendships WHERE status='accepted' AND (requester_id=v_uid OR recipient_id=v_uid)) r
   JOIN public.studyflow_square_profiles f ON f.user_id=r.user_id
   WHERE NOT EXISTS(SELECT 1 FROM public.studyflow_square_blocks b WHERE (b.user_id=v_uid AND b.blocked_id=f.user_id) OR (b.user_id=f.user_id AND b.blocked_id=v_uid));
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id::text,'userId',r.requester_id::text,'nickname',p.nickname,'friendCode',p.friend_code) ORDER BY r.id DESC),'[]') INTO v_metrics
   FROM public.studyflow_square_friendships r JOIN public.studyflow_square_profiles p ON p.user_id=r.requester_id WHERE r.recipient_id=v_uid AND r.status='pending';
   RETURN jsonb_build_object('ok',true,'items',v_items,'requests',v_metrics);
 ELSIF p_action='friend_request' THEN
   v_code:=upper(btrim(coalesce(p_input->>'friendCode','')));
   SELECT user_id INTO v_friend FROM public.studyflow_square_profiles WHERE friend_code=v_code;
   IF v_friend IS NULL OR v_friend=v_uid THEN RAISE EXCEPTION '找不到这位同学，请核对好友码'; END IF;
   IF EXISTS(SELECT 1 FROM public.studyflow_square_blocks WHERE (user_id=v_uid AND blocked_id=v_friend) OR (user_id=v_friend AND blocked_id=v_uid)) THEN RAISE EXCEPTION '当前无法向这位同学发送好友申请'; END IF;
   IF EXISTS(SELECT 1 FROM public.studyflow_square_friendships WHERE status='accepted' AND ((requester_id=v_uid AND recipient_id=v_friend) OR (requester_id=v_friend AND recipient_id=v_uid))) THEN RETURN jsonb_build_object('ok',true,'alreadyFriends',true); END IF;
   SELECT id INTO v_friend_request FROM public.studyflow_square_friendships WHERE requester_id=v_friend AND recipient_id=v_uid AND status='pending';
   IF FOUND THEN UPDATE public.studyflow_square_friendships SET status='accepted' WHERE id=v_friend_request;RETURN jsonb_build_object('ok',true,'acceptedIncoming',true); END IF;
   INSERT INTO public.studyflow_square_friendships(requester_id,recipient_id) VALUES(v_uid,v_friend) ON CONFLICT(requester_id,recipient_id) DO NOTHING;
   RETURN jsonb_build_object('ok',true,'sent',true);
 ELSIF p_action='friend_response' THEN
   IF coalesce(p_input->>'requestId','') !~ '^[1-9][0-9]{0,17}$' OR jsonb_typeof(p_input->'accept') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION '好友申请操作无效'; END IF;
   IF (p_input->>'accept')::boolean THEN
     UPDATE public.studyflow_square_friendships SET status='accepted' WHERE id=(p_input->>'requestId')::bigint AND recipient_id=v_uid AND status='pending';
   ELSE DELETE FROM public.studyflow_square_friendships WHERE id=(p_input->>'requestId')::bigint AND recipient_id=v_uid AND status='pending'; END IF;
   IF NOT FOUND THEN RAISE EXCEPTION '好友申请已处理或不属于当前账号'; END IF;
   RETURN jsonb_build_object('ok',true);
 ELSIF p_action='friend_remove' THEN
   v_code:=coalesce(p_input->>'userId','');
   DELETE FROM public.studyflow_square_friendships WHERE status='accepted' AND ((requester_id=v_uid AND recipient_id::text=v_code) OR (recipient_id=v_uid AND requester_id::text=v_code));
   RETURN jsonb_build_object('ok',true);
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
   v_visibility:=coalesce(p_input->>'visibility','public');v_friend_ids:=coalesce(p_input->'friendIds','[]'::jsonb);
   IF v_visibility NOT IN ('public','friends','selected') OR jsonb_typeof(v_friend_ids) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '动态可见范围无效'; END IF;
   IF jsonb_array_length(v_friend_ids)>50 THEN RAISE EXCEPTION '指定好友最多选择50位'; END IF;
   IF v_visibility='selected' AND jsonb_array_length(v_friend_ids)=0 THEN RAISE EXCEPTION '请至少选择一位好友，或改为好友可见'; END IF;
   IF v_visibility<>'selected' AND jsonb_array_length(v_friend_ids)>0 THEN RAISE EXCEPTION '只有指定好友可见时才能附加好友名单'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(v_friend_ids) ids(value) WHERE NOT EXISTS(
      SELECT 1 FROM public.studyflow_square_friendships f WHERE f.status='accepted' AND ((f.requester_id=v_uid AND f.recipient_id::text=ids.value) OR (f.recipient_id=v_uid AND f.requester_id::text=ids.value)))) THEN RAISE EXCEPTION '指定名单中包含非好友，请刷新好友列表'; END IF;
   SELECT id INTO v_id FROM public.studyflow_square_posts WHERE user_id=v_uid AND request_id=v_request;
   IF FOUND THEN
     IF EXISTS(SELECT 1 FROM public.studyflow_square_posts WHERE id=v_id AND status<>'deleted'
       AND (body IS DISTINCT FROM v_body OR nickname IS DISTINCT FROM v_nick OR avatar IS DISTINCT FROM v_avatar
       OR kind IS DISTINCT FROM p_input->>'kind' OR metrics IS DISTINCT FROM coalesce(p_input->'metrics','{}')
       OR visibility IS DISTINCT FROM v_visibility OR v_visibility='selected' AND
         (SELECT coalesce(jsonb_agg(a.friend_id::text ORDER BY a.friend_id),'[]') FROM public.studyflow_square_audience a WHERE a.post_id=v_id)
         IS DISTINCT FROM (SELECT coalesce(jsonb_agg(ids.value ORDER BY ids.value),'[]') FROM jsonb_array_elements_text(v_friend_ids) ids(value)))) THEN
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
   INSERT INTO public.studyflow_square_posts(user_id,request_id,kind,body,nickname,avatar,metrics,checkin_day,visibility)
   VALUES(v_uid,v_request,v_kind,v_body,v_nick,v_avatar,v_metrics,CASE WHEN v_kind='checkin' THEN v_day END,v_visibility) RETURNING id INTO v_id;
   IF v_visibility='selected' THEN INSERT INTO public.studyflow_square_audience(post_id,friend_id) SELECT v_id,ids.value::uuid FROM jsonb_array_elements_text(v_friend_ids) ids(value); END IF;
   RETURN jsonb_build_object('ok',true,'id',v_id::text);
 ELSIF p_action='feed' THEN
   IF coalesce(p_input->>'filter','all') NOT IN ('all','friends','checkin','mine') THEN RAISE EXCEPTION '动态筛选无效'; END IF;
   SELECT coalesce(jsonb_agg(item ORDER BY id DESC),'[]') INTO v_items FROM (
     SELECT p.id,jsonb_build_object('id',p.id::text,'userId',p.user_id::text,'nickname',p.nickname,'friendCode',(SELECT friend_code FROM public.studyflow_square_profiles WHERE user_id=p.user_id),'avatar',p.avatar,
       'kind',p.kind,'body',p.body,'metrics',p.metrics,'day',p.checkin_day,'createdAt',p.created_at,'status',p.status,'visibility',p.visibility,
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
         AND NOT EXISTS(SELECT 1 FROM public.studyflow_square_reports r WHERE r.user_id=v_uid AND r.post_id=p.id)
         AND (
           p.user_id=v_uid OR p.visibility='public' OR
           (p.visibility='friends' AND EXISTS(
             SELECT 1 FROM public.studyflow_square_friendships f WHERE f.status='accepted' AND
               ((f.requester_id=v_uid AND f.recipient_id=p.user_id) OR (f.recipient_id=v_uid AND f.requester_id=p.user_id))
           )) OR
           (p.visibility='selected' AND EXISTS(
             SELECT 1 FROM public.studyflow_square_audience a WHERE a.post_id=p.id AND a.friend_id=v_uid
           ))
         )
         AND (coalesce(p_input->>'filter','all')<>'friends' OR (p.user_id<>v_uid AND EXISTS(
           SELECT 1 FROM public.studyflow_square_friendships f WHERE f.status='accepted' AND
             ((f.requester_id=v_uid AND f.recipient_id=p.user_id) OR (f.recipient_id=v_uid AND f.requester_id=p.user_id))
         )))))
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
   IF v_author IS NULL OR v_author=v_uid OR NOT EXISTS(SELECT 1 FROM public.studyflow_server_users WHERE id=v_author) OR jsonb_typeof(p_input->'blocked') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION '屏蔽对象无效'; END IF;
   IF (p_input->>'blocked')::boolean THEN
     IF (SELECT count(*) FROM public.studyflow_square_blocks WHERE user_id=v_uid)>=500 THEN RAISE EXCEPTION '屏蔽列表已满，请先解除部分屏蔽'; END IF;
     INSERT INTO public.studyflow_square_blocks(user_id,blocked_id) VALUES(v_uid,v_author) ON CONFLICT DO NOTHING;
     DELETE FROM public.studyflow_square_friendships WHERE (requester_id=v_uid AND recipient_id=v_author) OR (requester_id=v_author AND recipient_id=v_uid);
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
   AND (p.user_id=v_uid OR p.visibility='public' OR p.visibility='friends' AND EXISTS(SELECT 1 FROM public.studyflow_square_friendships f WHERE f.status='accepted' AND ((f.requester_id=v_uid AND f.recipient_id=p.user_id) OR (f.recipient_id=v_uid AND f.requester_id=p.user_id))) OR p.visibility='selected' AND EXISTS(SELECT 1 FROM public.studyflow_square_audience a WHERE a.post_id=p.id AND a.friend_id=v_uid))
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
REVOKE ALL ON FUNCTION public.studyflow_square(text,jsonb) FROM PUBLIC;

COMMIT;
