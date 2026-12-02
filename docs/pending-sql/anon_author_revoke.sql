-- 익명 작성자 숨기기 마지막 단계 — 아직 실행하지 않음
-- 실행 조건: 끼워 읽기를 view 로 바꾼 앱(커밋 「익명 보호: 끼워 읽기를 가린 창구로」, 1.0.5)이 대부분의 사용자에게 퍼진 뒤
-- 실행 전 확인: ① 시험 실행(마지막에 raise exception 으로 되돌리기)으로 view 결과 차이 0
--              ② 적용 직후 실기/시뮬에서 게시판 목록·홈·저장한 글·내 댓글·講義評価가 보이는지 바로 확인
--              ③ postgres_logs 에 「permission denied」 가 없는지 (있으면 아래 「되돌리기」 즉시)
alter view public.posts_v set (security_invoker = false);
alter view public.post_comments_v set (security_invoker = false);
alter view public.course_reviews_v set (security_invoker = false);
alter view public.course_review_comments_v set (security_invoker = false);

revoke select on public.posts, public.post_comments, public.course_reviews, public.course_review_comments from public, anon, authenticated;
grant select (id, category, title, body, is_anonymous, like_count, created_at, university, image_urls, is_hidden)
  on public.posts to authenticated;
grant select (id, post_id, body, is_anonymous, created_at, like_count, is_hidden)
  on public.post_comments to authenticated;
grant select (id, course_name, professor_name, rating, comment, tags, created_at, university, is_hidden)
  on public.course_reviews to authenticated;
grant select (id, review_id, body, is_anonymous, is_hidden, created_at)
  on public.course_review_comments to authenticated;
revoke select, update on public.user_blocks from public, anon, authenticated;
grant select (id, blocker_id, created_at) on public.user_blocks to authenticated;

-- 되돌리기 = supabase/migrations/20261203_anon_author_step2_rollback_grants.sql
