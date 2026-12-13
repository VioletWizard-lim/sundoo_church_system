-- =========================================================
-- 002. 계정과 부서별 권한
--
--   관리자 : 모든 부서. 부서 생성/수정/삭제, 모든 계정 관리
--   서기   : 담당 부서. 반/학생 추가·수정·삭제, 출석·달란트 입력, 교사 계정 관리
--   교사   : 담당 부서. 출석·달란트 입력, 새친구 추가 (반/학생 명부 수정 불가)
--   그 외  : 아무것도 볼 수 없음
--
-- 계정 생성/비밀번호 변경은 웹앱 서버(SUPABASE_SERVICE_ROLE_KEY)가 처리합니다.
-- 001_initial_schema.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 실행하세요.
-- =========================================================

-- 1. 계정 정보 (로그인 ID, 이름)
create table if not exists public.staff (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  login_id    text not null unique,
  name        text not null,
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- 2. 계정 <-> 부서 (역할: 서기 / 교사)
create table if not exists public.department_staff (
  department_id  bigint not null references public.departments(id) on delete cascade,
  user_id        uuid   not null references public.staff(user_id) on delete cascade,
  role           text   not null default 'teacher' check (role in ('secretary', 'teacher')),
  primary key (department_id, user_id)
);

-- 3. 권한 확인 함수
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and is_admin);
$$;

-- 부서를 볼 수 있는가 (관리자, 서기, 교사)
create or replace function public.can_access_department(dept bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.department_staff
                  where user_id = auth.uid() and department_id = dept);
$$;

-- 부서의 반/학생/교사 계정을 관리할 수 있는가 (관리자, 서기)
create or replace function public.can_manage_department(dept bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.department_staff
                  where user_id = auth.uid() and department_id = dept and role = 'secretary');
$$;

-- 4. 001 의 "로그인하면 전부 허용" 규칙 제거
drop policy if exists "teachers full access" on public.departments;
drop policy if exists "teachers full access" on public.classes;
drop policy if exists "teachers full access" on public.students;
drop policy if exists "teachers full access" on public.services;
drop policy if exists "teachers full access" on public.attendance;
drop policy if exists "teachers full access" on public.talent_adjustments;

-- 5. 새 규칙
alter table public.staff            enable row level security;
alter table public.department_staff enable row level security;

-- 계정: 본인 / 관리자 / 같은 부서를 관리하는 서기만 조회. 변경은 서버에서만.
create policy "staff read" on public.staff
  for select to authenticated using (
    user_id = auth.uid() or public.is_admin()
    or exists (select 1 from public.department_staff ds
                where ds.user_id = staff.user_id
                  and public.can_manage_department(ds.department_id))
  );

create policy "department_staff read" on public.department_staff
  for select to authenticated using (
    user_id = auth.uid() or public.can_manage_department(department_id)
  );

-- 부서: 담당 부서만 보임. 생성/수정/삭제는 관리자
create policy "departments read" on public.departments
  for select to authenticated using (public.can_access_department(id));
create policy "departments admin insert" on public.departments
  for insert to authenticated with check (public.is_admin());
create policy "departments admin update" on public.departments
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "departments admin delete" on public.departments
  for delete to authenticated using (public.is_admin());

-- 반: 교사는 조회만, 서기/관리자는 전부
create policy "classes read" on public.classes
  for select to authenticated using (public.can_access_department(department_id));
create policy "classes manage insert" on public.classes
  for insert to authenticated with check (public.can_manage_department(department_id));
create policy "classes manage update" on public.classes
  for update to authenticated
  using (public.can_manage_department(department_id))
  with check (public.can_manage_department(department_id));
create policy "classes manage delete" on public.classes
  for delete to authenticated using (public.can_manage_department(department_id));

-- 학생: 교사는 조회 + 새친구 추가만, 서기/관리자는 전부
create policy "students read" on public.students
  for select to authenticated using (public.can_access_department(department_id));
create policy "students insert" on public.students
  for insert to authenticated with check (
    public.can_manage_department(department_id)
    or (member_type = 'visitor' and public.can_access_department(department_id))
  );
create policy "students manage update" on public.students
  for update to authenticated
  using (public.can_manage_department(department_id))
  with check (public.can_manage_department(department_id));
create policy "students manage delete" on public.students
  for delete to authenticated using (public.can_manage_department(department_id));

-- 모임 / 출석 / 달란트: 부서 담당자 모두
create policy "services by department" on public.services
  for all to authenticated
  using (public.can_access_department(department_id))
  with check (public.can_access_department(department_id));

create policy "attendance by department" on public.attendance
  for all to authenticated
  using (public.can_access_department((select department_id from public.services s where s.id = service_id)))
  with check (
    public.can_access_department((select department_id from public.services s where s.id = service_id))
    and public.can_access_department((select department_id from public.students st where st.id = student_id))
  );

create policy "talent_adjustments by department" on public.talent_adjustments
  for all to authenticated
  using (public.can_access_department((select department_id from public.students st where st.id = student_id)))
  with check (public.can_access_department((select department_id from public.students st where st.id = student_id)));

-- =========================================================
-- 6. 첫 관리자 지정 (한 번만)
--   (1) Supabase > Authentication > Users > Add user > Create new user
--       Email: admin@sundoo.local / Password: 원하는 비밀번호 / Auto Confirm User 체크
--   (2) 아래 주석(--)을 지우고 실행
--   (3) 웹앱에서 아이디 admin 으로 로그인
-- =========================================================
-- insert into public.staff (user_id, login_id, name, is_admin)
-- select id, 'admin', '관리자', true from auth.users where email = 'admin@sundoo.local';
