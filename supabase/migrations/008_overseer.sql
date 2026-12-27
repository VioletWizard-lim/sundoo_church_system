-- =========================================================
-- 008. 교육목사 권한 (전체 부서 보기 전용)
--
--   - staff.is_overseer 가 켜진 계정은 모든 부서의
--     부서·반·학생 명부·주일·출석·달란트를 "볼 수만" 있다.
--   - 출석 체크, 학생·반 추가/수정/삭제는 기존 규칙 그대로
--     (자기 담당 부서에서만, 교역자 권한으로 가능).
--   - 결석 사유·학생 메모는 그대로 담임과 그 부서 교역자만 (교육목사라도 담당 부서만).
--   - is_overseer 는 관리자만 웹앱 서버(service_role)를 통해 바꿀 수 있다
--     (004 에서 staff 변경은 authenticated 에게 막혀 있음).
--
-- 007_manual_long_absence.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 실행하세요.
-- 여러 번 실행해도 안전합니다.
-- =========================================================

alter table public.staff
  add column if not exists is_overseer boolean not null default false;

-- 내가 교육목사인가
create or replace function public.is_overseer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and is_overseer);
$$;
revoke all on function public.is_overseer() from public, anon;
grant execute on function public.is_overseer() to authenticated;

-- 읽기 규칙에만 "또는 교육목사" 를 더한다 (쓰기 규칙은 건드리지 않음)
drop policy if exists "departments read" on public.departments;
create policy "departments read" on public.departments
  for select to authenticated using (public.can_access_department(id) or public.is_overseer());

drop policy if exists "classes read" on public.classes;
create policy "classes read" on public.classes
  for select to authenticated using (
    public.can_manage_department(department_id) or public.is_class_teacher(id) or public.is_overseer()
  );

drop policy if exists "students read" on public.students;
create policy "students read" on public.students
  for select to authenticated using (
    public.can_manage_department(department_id)
    or (member_type = 'member' and class_id is not null and public.is_class_teacher(class_id))
    or public.is_overseer()
  );

drop policy if exists "services read" on public.services;
create policy "services read" on public.services
  for select to authenticated using (public.can_access_department(department_id) or public.is_overseer());

-- 출석·달란트: 기존 "for all" 규칙은 그대로 두고, 교육목사용 조회 규칙만 추가
drop policy if exists "attendance overseer read" on public.attendance;
create policy "attendance overseer read" on public.attendance
  for select to authenticated using (public.is_overseer());

drop policy if exists "talent_adjustments overseer read" on public.talent_adjustments;
create policy "talent_adjustments overseer read" on public.talent_adjustments
  for select to authenticated using (public.is_overseer());
