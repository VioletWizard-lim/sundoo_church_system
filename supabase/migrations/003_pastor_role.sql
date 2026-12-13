-- =========================================================
-- 003. 교역자 역할 추가
--
--   관리자 > 교역자 > 서기 > 교사
--   교역자 : 담당 부서. 서기 권한 전부 + 서기/교사 계정 생성·비밀번호 재설정·삭제
--
-- 002_department_permissions.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 실행하세요.
-- =========================================================

alter table public.department_staff drop constraint if exists department_staff_role_check;
alter table public.department_staff
  add constraint department_staff_role_check check (role in ('pastor', 'secretary', 'teacher'));

-- 부서의 반/학생/계정을 관리할 수 있는가 (관리자, 교역자, 서기)
create or replace function public.can_manage_department(dept bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.department_staff
                  where user_id = auth.uid() and department_id = dept
                    and role in ('pastor', 'secretary'));
$$;
