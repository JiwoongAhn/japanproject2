-- 2026-12-03 2단계(20261203_anon_author_step2.sql)를 적용했더니 게시판 목록이 빈 채로 보였다 (약 2분, 바로 되돌림).
--   원인: 앱의 post_comments(count) 끼워 읽기를 PostgREST 가 「표 전체 칸(whole-row)」 참조로 만든다
--         → user_id 칸 읽기를 막으니 permission denied for table post_comments.
--   그래서 권한 회수·view 소유자 권한만 되돌린다. my_blocked_ids 함수·RLS 정책·view 의 WHERE 는 결과가 같아 그대로 둔다
--   (전 사용자 37명 기준 view 결과 차이 0 확인).
--   다음: 앱이 끼워 읽기를 view(posts:posts_v, post_comments:post_comments_v)로 바꾼 버전(1.0.5)이 퍼진 뒤
--         docs/pending-sql/anon_author_revoke.sql 을 실행한다.
grant select on public.posts, public.post_comments, public.course_reviews, public.course_review_comments to authenticated;
grant select, update on public.user_blocks to authenticated;
alter view public.posts_v set (security_invoker = true);
alter view public.post_comments_v set (security_invoker = true);
alter view public.course_reviews_v set (security_invoker = true);
alter view public.course_review_comments_v set (security_invoker = true);
