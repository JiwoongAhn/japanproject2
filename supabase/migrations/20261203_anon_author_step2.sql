-- 익명 작성자 숨기기 2단계 (2026-12-03, 보안 A1) — 1단계 = 20261118_anon_author_views.sql
-- ⚠️ 적용 직후 권한 부분은 되돌렸다 → 20261203_anon_author_step2_rollback_grants.sql (이유는 그 파일). 남은 회수 = docs/pending-sql/anon_author_revoke.sql
--   1단계 뒤로 앱은 「가린 창구」 view 만 읽는다. 하지만 원래 표의 user_id 는 아직 누구나(같은 학교) 읽을 수 있어
--   직접 API 를 부르면 익명 글의 작성자 ID 를 모을 수 있었다. 이 파일이 그 길을 막는다.
--
--   ① 원래 표 4개: 표 전체 읽기 권한을 거두고 user_id 를 뺀 칸만 다시 준다
--   ② user_blocks: blocked_id 읽기도 막는다 (차단 → 상대 ID → 실명 글과 대조 방지). 앱은 id·created_at 만 읽는다
--   ③ RLS 의 「내가 차단한 사람」 조건은 blocked_id 를 읽으므로 → 소유자 권한 함수 my_blocked_ids() 로 바꾼다
--   ④ view 4개: 원래 표의 user_id 를 읽어야 is_mine·가리기를 계산할 수 있다 → 소유자 권한 view 로 바꾸고
--      원래 표의 RLS(같은 학교 · 숨김 · 차단)를 view 안의 WHERE 로 그대로 옮긴다.
--      security_barrier: 사용자가 건 조건이 WHERE 보다 먼저 실행돼 숨은 줄이 새는 것을 막는다
--
--   옛 버전 앱(1단계 OTA 전, select('*') 로 원래 표를 읽음)은 다음 업데이트를 받을 때까지 게시판·講義評価 오류 (사용자 합의)
--   되돌리기: 맨 아래 주석의 「되돌리기」 블록

-- ③ 내가 차단한 사람 목록 (blocked_id 를 직접 못 읽게 된 뒤에도 RLS·view 가 쓸 수 있게)
create or replace function public.my_blocked_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ub.blocked_id from public.user_blocks ub where ub.blocker_id = (select auth.uid());
$$;
revoke execute on function public.my_blocked_ids() from public, anon;
grant execute on function public.my_blocked_ids() to authenticated;

alter policy "같은 학교 게시글만 조회" on public.posts using (
  university = public.get_my_university()
  and ((select auth.uid()) = user_id or (is_hidden = false and not (user_id in (select public.my_blocked_ids()))))
);
alter policy "같은 학교 댓글만 조회" on public.post_comments using (
  exists (select 1 from public.posts where posts.id = post_comments.post_id and posts.university = public.get_my_university())
  and ((select auth.uid()) = user_id or (is_hidden = false and not (user_id in (select public.my_blocked_ids()))))
);
alter policy "같은 학교 강의평가만 조회" on public.course_reviews using (
  university = public.get_my_university()
  and ((select auth.uid()) = user_id or (is_hidden = false and not (user_id in (select public.my_blocked_ids()))))
);
alter policy "같은 학교 강의평가 댓글만 조회" on public.course_review_comments using (
  exists (select 1 from public.course_reviews r where r.id = course_review_comments.review_id and r.university = public.get_my_university())
  and ((select auth.uid()) = user_id or (is_hidden = false and not (user_id in (select public.my_blocked_ids()))))
);

-- ④ view — 소유자(postgres) 권한으로 읽고, 보이는 범위는 원래 RLS 와 똑같이
--   「내가 볼 수 있는 글」 = 같은 학교 + (내 글 또는 (숨김 아님 + 차단한 사람 글 아님))
--   댓글은 그 위에 「부모 글이 내게 보이는가」까지 (security_invoker 때 부모 표 RLS 가 하던 일)
create or replace view public.posts_v with (security_invoker = false, security_barrier = true) as
select
  p.id,
  case when p.is_anonymous and p.user_id is distinct from (select auth.uid()) then null else p.user_id end as user_id,
  p.category, p.title, p.body, p.is_anonymous, p.like_count, p.created_at, p.university, p.image_urls, p.is_hidden,
  (p.user_id = (select auth.uid())) as is_mine
from public.posts p
where p.university = public.get_my_university()
  and (p.user_id = (select auth.uid()) or (p.is_hidden = false and not (p.user_id in (select public.my_blocked_ids()))));

create or replace view public.post_comments_v with (security_invoker = false, security_barrier = true) as
select
  c.id, c.post_id,
  case when c.is_anonymous and c.user_id is distinct from (select auth.uid()) then null else c.user_id end as user_id,
  c.body, c.is_anonymous, c.created_at, c.like_count, c.is_hidden,
  (c.user_id = (select auth.uid())) as is_mine,
  exists (select 1 from public.posts p where p.id = c.post_id and p.user_id = c.user_id) as is_post_author
from public.post_comments c
where exists (
    select 1 from public.posts p
    where p.id = c.post_id
      and p.university = public.get_my_university()
      and (p.user_id = (select auth.uid()) or (p.is_hidden = false and not (p.user_id in (select public.my_blocked_ids()))))
  )
  and (c.user_id = (select auth.uid()) or (c.is_hidden = false and not (c.user_id in (select public.my_blocked_ids()))));

create or replace view public.course_reviews_v with (security_invoker = false, security_barrier = true) as
select
  r.id,
  case when r.user_id is distinct from (select auth.uid()) then null else r.user_id end as user_id,
  r.course_name, r.professor_name, r.rating, r.comment, r.tags, r.created_at, r.university, r.is_hidden,
  (r.user_id = (select auth.uid())) as is_mine
from public.course_reviews r
where r.university = public.get_my_university()
  and (r.user_id = (select auth.uid()) or (r.is_hidden = false and not (r.user_id in (select public.my_blocked_ids()))));

create or replace view public.course_review_comments_v with (security_invoker = false, security_barrier = true) as
select
  c.id, c.review_id,
  case when c.is_anonymous and c.user_id is distinct from (select auth.uid()) then null else c.user_id end as user_id,
  c.body, c.is_anonymous, c.is_hidden, c.created_at,
  (c.user_id = (select auth.uid())) as is_mine
from public.course_review_comments c
where exists (
    select 1 from public.course_reviews r
    where r.id = c.review_id
      and r.university = public.get_my_university()
      and (r.user_id = (select auth.uid()) or (r.is_hidden = false and not (r.user_id in (select public.my_blocked_ids()))))
  )
  and (c.user_id = (select auth.uid()) or (c.is_hidden = false and not (c.user_id in (select public.my_blocked_ids()))));

revoke all on public.posts_v, public.post_comments_v, public.course_reviews_v, public.course_review_comments_v from public, anon;
grant select on public.posts_v, public.post_comments_v, public.course_reviews_v, public.course_review_comments_v to authenticated;

-- ① 원래 표: user_id 를 뺀 칸만 읽기 (지우기·고치기의 .eq('id') 에는 id 읽기가 필요하다)
revoke select on public.posts, public.post_comments, public.course_reviews, public.course_review_comments from public, anon, authenticated;
grant select (id, category, title, body, is_anonymous, like_count, created_at, university, image_urls, is_hidden)
  on public.posts to authenticated;
grant select (id, post_id, body, is_anonymous, created_at, like_count, is_hidden)
  on public.post_comments to authenticated;
grant select (id, course_name, professor_name, rating, comment, tags, created_at, university, is_hidden)
  on public.course_reviews to authenticated;
grant select (id, review_id, body, is_anonymous, is_hidden, created_at)
  on public.course_review_comments to authenticated;

-- ② user_blocks: blocked_id 읽기 금지, 고치기(UPDATE)도 쓸 일이 없어 거둔다. 추가(INSERT)·삭제는 그대로
revoke select, update on public.user_blocks from public, anon, authenticated;
grant select (id, blocker_id, created_at) on public.user_blocks to authenticated;

-- 되돌리기 (문제가 생기면 이 블록만 실행):
--   grant select on public.posts, public.post_comments, public.course_reviews, public.course_review_comments to authenticated;
--   grant select, update on public.user_blocks to authenticated;
--   alter view public.posts_v set (security_invoker = true); -- 나머지 view 3개도 같게
