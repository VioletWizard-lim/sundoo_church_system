-- =========================================================
-- 006. 결석 사유 / 학생 메모 (담임 작성, 교역자만 열람)
--
--   - absence_reasons : 주일별 결석 사유 (학생 x 모임 하나에 하나)
--   - student_notes   : 학생별 메모 (날짜와 상관없이 여러 개)
--
--   작성·수정 : 그 학생 반의 담임 교사 (005 의 담임 지정 기준)
--               학생 메모 수정·삭제는 쓴 사람 본인만
--   열람      : 담임 교사 + 그 부서 교역자
--   관리자·서기는 앱에서 볼 수 없음
--
-- 005_class_teachers.sql 을 실행한 뒤 이 파일을 SQL Editor 에서 실행하세요.
-- 여러 번 실행해도 안전합니다.
-- =========================================================

-- 1. 표
create table if not exists public.absence_reasons (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references public.students(id) on delete cascade,
  service_id  bigint not null references public.services(id) on delete cascade,
  reason      text   not null check (char_length(reason) between 1 and 500),
  written_by  uuid   not null default auth.uid() references public.staff(user_id) on delete cascade,
  updated_at  timestamptz not null default now(),
  unique (student_id, service_id)
);

create table if not exists public.student_notes (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references public.students(id) on delete cascade,
  note        text   not null check (char_length(note) between 1 and 1000),
  written_by  uuid   not null default auth.uid() references public.staff(user_id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists student_notes_student_idx on public.student_notes(student_id);

-- 수정 시각 자동 기록
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists absence_reasons_touch on public.absence_reasons;
create trigger absence_reasons_touch before update on public.absence_reasons
  for each row execute function public.touch_updated_at();
drop trigger if exists student_notes_touch on public.student_notes;
create trigger student_notes_touch before update on public.student_notes
  for each row execute function public.touch_updated_at();

-- 2. 권한 확인 함수
-- 이 부서의 교역자인가
create or replace function public.is_pastor_of(dept bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.department_staff
                  where user_id = auth.uid() and department_id = dept and role = 'pastor');
$$;

-- 이 학생 반의 담임인가
create or replace function public.is_student_class_teacher(sid bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.students st
                  where st.id = sid and st.member_type = 'member' and st.class_id is not null
                    and public.is_class_teacher(st.class_id));
$$;

-- 이 학생 부서의 교역자인가
create or replace function public.is_student_pastor(sid bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.students st
                  where st.id = sid and public.is_pastor_of(st.department_id));
$$;

revoke all on function public.is_pastor_of(bigint) from public, anon;
revoke all on function public.is_student_class_teacher(bigint) from public, anon;
revoke all on function public.is_student_pastor(bigint) from public, anon;
grant execute on function public.is_pastor_of(bigint) to authenticated;
grant execute on function public.is_student_class_teacher(bigint) to authenticated;
grant execute on function public.is_student_pastor(bigint) to authenticated;

-- 3. 접근 권한
alter table public.absence_reasons enable row level security;
alter table public.student_notes enable row level security;

revoke all on public.absence_reasons, public.student_notes from anon;
grant select, insert, update, delete on public.absence_reasons, public.student_notes to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant all on public.absence_reasons, public.student_notes to service_role;

-- 결석 사유: 담임이 쓰고 고침, 담임·교역자가 봄
drop policy if exists "absence_reasons read" on public.absence_reasons;
drop policy if exists "absence_reasons insert" on public.absence_reasons;
drop policy if exists "absence_reasons update" on public.absence_reasons;
drop policy if exists "absence_reasons delete" on public.absence_reasons;
create policy "absence_reasons read" on public.absence_reasons
  for select to authenticated using (
    public.is_student_class_teacher(student_id) or public.is_student_pastor(student_id)
  );
create policy "absence_reasons insert" on public.absence_reasons
  for insert to authenticated with check (
    public.is_student_class_teacher(student_id)
    and written_by = auth.uid()
    and (select department_id from public.services s where s.id = service_id)
      = (select department_id from public.students st where st.id = student_id)
  );
create policy "absence_reasons update" on public.absence_reasons
  for update to authenticated
  using (public.is_student_class_teacher(student_id))
  with check (
    public.is_student_class_teacher(student_id)
    and written_by = auth.uid()
    and (select department_id from public.services s where s.id = service_id)
      = (select department_id from public.students st where st.id = student_id)
  );
create policy "absence_reasons delete" on public.absence_reasons
  for delete to authenticated using (public.is_student_class_teacher(student_id));

-- 학생 메모: 담임이 쓰고, 쓴 사람만 고치고 지움, 담임·교역자가 봄
drop policy if exists "student_notes read" on public.student_notes;
drop policy if exists "student_notes insert" on public.student_notes;
drop policy if exists "student_notes update" on public.student_notes;
drop policy if exists "student_notes delete" on public.student_notes;
create policy "student_notes read" on public.student_notes
  for select to authenticated using (
    public.is_student_class_teacher(student_id) or public.is_student_pastor(student_id)
  );
create policy "student_notes insert" on public.student_notes
  for insert to authenticated with check (
    public.is_student_class_teacher(student_id) and written_by = auth.uid()
  );
create policy "student_notes update" on public.student_notes
  for update to authenticated
  using (written_by = auth.uid() and public.is_student_class_teacher(student_id))
  with check (written_by = auth.uid() and public.is_student_class_teacher(student_id));
create policy "student_notes delete" on public.student_notes
  for delete to authenticated
  using (written_by = auth.uid() and public.is_student_class_teacher(student_id));
