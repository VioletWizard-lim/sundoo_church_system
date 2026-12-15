-- =========================================================
-- 005. 담임 교사: 교사는 자기 반만
--
--   - 반마다 담임 교사 계정을 1명 지정 (classes.teacher_user_id)
--   - 교사: 담임인 반의 재적 학생만 보고, 출석·달란트를 기록
--           (다른 반 학생, 새친구/방문자는 보이지 않음)
--   - 관리자·교역자·서기: 지금처럼 부서 전체
--   - 담임으로 지정돼 있어도 그 부서 소속이 아니면 권한 없음
--
-- 004_table_grants.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 실행하세요.
-- 여러 번 실행해도 안전합니다.
-- =========================================================

-- 1. 반의 담임 계정
alter table public.classes
  add column if not exists teacher_user_id uuid references public.staff(user_id) on delete set null;
create index if not exists classes_teacher_user_id_idx on public.classes(teacher_user_id);

-- 2. 권한 확인 함수
-- 내가 이 반의 담임인가 (그 부서 소속이어야 함)
create or replace function public.is_class_teacher(cls bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.classes c
      join public.department_staff ds
        on ds.department_id = c.department_id and ds.user_id = auth.uid()
     where c.id = cls and c.teacher_user_id = auth.uid()
  );
$$;

-- 이 학생을 볼 수 있는가 (부서 관리자이거나, 담임 반의 재적 학생)
create or replace function public.can_see_student(sid bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.students st
     where st.id = sid
       and (public.can_manage_department(st.department_id)
            or (st.member_type = 'member' and st.class_id is not null
                and public.is_class_teacher(st.class_id)))
  );
$$;

revoke all on function public.is_class_teacher(bigint) from public, anon;
revoke all on function public.can_see_student(bigint) from public, anon;
grant execute on function public.is_class_teacher(bigint) to authenticated;
grant execute on function public.can_see_student(bigint) to authenticated;

-- 3. 반: 관리자·교역자·서기는 부서 전체, 교사는 담임 반만
drop policy if exists "classes read" on public.classes;
create policy "classes read" on public.classes
  for select to authenticated using (
    public.can_manage_department(department_id) or public.is_class_teacher(id)
  );

-- 4. 학생: 교사는 담임 반의 재적 학생만 조회, 추가는 관리자·교역자·서기만
drop policy if exists "students read" on public.students;
create policy "students read" on public.students
  for select to authenticated using (
    public.can_manage_department(department_id)
    or (member_type = 'member' and class_id is not null and public.is_class_teacher(class_id))
  );

drop policy if exists "students insert" on public.students;
create policy "students insert" on public.students
  for insert to authenticated with check (public.can_manage_department(department_id));

-- 5. 모임(주일): 부서 사람 누구나 조회.
--    교사는 '모임 있음'으로 새로 만들기만 가능, '모임 없음' 변경·삭제는 관리자·교역자·서기
drop policy if exists "services by department" on public.services;
drop policy if exists "services read" on public.services;
drop policy if exists "services insert" on public.services;
drop policy if exists "services manage update" on public.services;
drop policy if exists "services manage delete" on public.services;
create policy "services read" on public.services
  for select to authenticated using (public.can_access_department(department_id));
create policy "services insert" on public.services
  for insert to authenticated with check (
    public.can_manage_department(department_id)
    or (is_held and public.can_access_department(department_id))
  );
create policy "services manage update" on public.services
  for update to authenticated
  using (public.can_manage_department(department_id))
  with check (public.can_manage_department(department_id));
create policy "services manage delete" on public.services
  for delete to authenticated using (public.can_manage_department(department_id));

-- 6. 출석: 볼 수 있는 학생의 출석만 조회·기록 (학생과 모임은 같은 부서여야 함)
drop policy if exists "attendance by department" on public.attendance;
drop policy if exists "attendance by student" on public.attendance;
create policy "attendance by student" on public.attendance
  for all to authenticated
  using (public.can_see_student(student_id))
  with check (
    public.can_see_student(student_id)
    and (select department_id from public.services s where s.id = service_id)
      = (select department_id from public.students st where st.id = student_id)
  );

-- 7. 달란트 조정: 볼 수 있는 학생만
drop policy if exists "talent_adjustments by department" on public.talent_adjustments;
drop policy if exists "talent_adjustments by student" on public.talent_adjustments;
create policy "talent_adjustments by student" on public.talent_adjustments
  for all to authenticated
  using (public.can_see_student(student_id))
  with check (public.can_see_student(student_id));
