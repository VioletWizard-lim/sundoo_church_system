-- =========================================================
-- 004. 테이블 접근 권한(grant) 명시
--
--   - 로그인하지 않은 사용자(anon): 테이블 접근 전부 차단
--   - 로그인한 사용자(authenticated): 테이블 접근은 허용하되,
--     실제로 어떤 행을 보고 바꿀 수 있는지는 RLS 규칙(002, 003)이 결정
--   - staff, department_staff 변경은 웹앱 서버(service_role)만
--
-- 003_pastor_role.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 실행하세요.
-- 여러 번 실행해도 안전합니다.
-- =========================================================

revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;

grant usage on schema public to authenticated;

grant select, insert, update, delete on
  public.departments,
  public.classes,
  public.students,
  public.services,
  public.attendance,
  public.talent_adjustments
to authenticated;

grant select on
  public.staff,
  public.department_staff,
  public.student_summary,
  public.class_roster,
  public.class_attendance
to authenticated;

revoke insert, update, delete on public.staff, public.department_staff from authenticated;

grant usage, select on all sequences in schema public to authenticated;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
