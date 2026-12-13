-- =========================================================
-- 선두 교회학교 관리 시스템 - 초기 스키마
-- Supabase 대시보드 > SQL Editor 에 붙여넣고 Run
--
-- 시트 구조와의 대응
--   부서별 시트                        -> departments (부서마다 달란트 사용 여부 선택)
--   출석 인원 탭의 반별 줄             -> classes
--   재적 없이 출석만 한 줄             -> students.member_type = 'visitor' (새친구/방문자)
--   학생 명부 (이름~주소)              -> students
--   주일 날짜 열 (01월 04일 ...)       -> services (부서별 모임 날짜)
--   날짜 칸 (숫자 = 그날 받은 달란트)  -> attendance  (행이 있으면 출석)
--   비어있는 칸                        -> 결석 (행 없음)
--   총 달란트 / 출석률                 -> student_summary 뷰에서 자동 계산
--   출석 인원 탭 (반별 재적/출석 인원) -> class_roster, class_attendance 뷰
-- =========================================================

-- 1. 부서
create table if not exists public.departments (
  id              bigint generated always as identity primary key,
  name            text not null unique,                   -- 예: 유치부, 초등부, 중고등부
  uses_talent     boolean not null default true,          -- false 면 출석체크만
  default_talent  integer not null default 7 check (default_talent >= 0),  -- 출석 시 기본 달란트
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now()
);

-- 2. 반 (부서 안의 선생님별 반)
create table if not exists public.classes (
  id             bigint generated always as identity primary key,
  department_id  bigint not null references public.departments(id) on delete cascade,
  name           text not null,                           -- 예: 1반, 믿음반
  teacher_name   text,                                    -- 담당 선생님
  sort_order     integer not null default 0,
  is_active      boolean not null default true,
  unique (department_id, name)
);

-- 3. 학생
--    member_type: 'member'  = 재적 학생 (반에 소속, 재적 인원에 포함)
--                 'visitor' = 새친구/방문자 (재적 인원에서 제외, 출석 인원에는 포함)
--    새친구가 등록하면 member_type 을 'member' 로 바꾸고 반을 지정하면 됩니다.
create table if not exists public.students (
  id             bigint generated always as identity primary key,
  department_id  bigint references public.departments(id) on delete set null,
  class_id       bigint references public.classes(id) on delete set null,
  member_type    text not null default 'member' check (member_type in ('member', 'visitor')),
  name           text not null,                           -- 이름
  gender         text check (gender in ('남', '여')),     -- 성별
  birth_date     date,                                    -- 생년월일
  school         text,                                    -- 학교
  phone          text,                                    -- 연락처
  parent_phone   text,                                    -- 부모 연락처
  address        text,                                    -- 주소
  registered_at  date not null default current_date,      -- 등록일 (출석률 계산 기준)
  is_active      boolean not null default true,           -- 재적 여부
  created_at     timestamptz not null default now()
);
create index if not exists students_department_idx on public.students (department_id);
create index if not exists students_class_idx on public.students (class_id);

-- 4. 모임(주일) 목록: 시트의 날짜 열. 부서마다 따로 관리
--    02월 15일처럼 모임이 없던 날은 만들지 않거나 is_held = false
create table if not exists public.services (
  id             bigint generated always as identity primary key,
  department_id  bigint not null references public.departments(id) on delete cascade,
  date           date not null,
  is_held        boolean not null default true,
  memo           text,
  unique (department_id, date)
);

-- 5. 출석 (시트의 칸 하나 = 1줄, 행이 있으면 출석)
--    talent: 그날 받은 달란트. 달란트를 쓰지 않는 부서는 null
create table if not exists public.attendance (
  student_id  bigint not null references public.students(id) on delete cascade,
  service_id  bigint not null references public.services(id) on delete cascade,
  talent      integer check (talent >= 0),
  created_at  timestamptz not null default now(),
  primary key (student_id, service_id)
);
create index if not exists attendance_service_idx on public.attendance (service_id);

-- 6. 달란트 사용/조정 (달란트 시장 사용 -10, 특별 보너스 +5 등)
create table if not exists public.talent_adjustments (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references public.students(id) on delete cascade,
  date        date not null default current_date,
  amount      integer not null check (amount <> 0),
  reason      text,
  created_at  timestamptz not null default now()
);
create index if not exists talent_adj_student_idx on public.talent_adjustments (student_id);

-- 7. 학생별 요약 뷰
--    total_talents   : 달란트를 쓰지 않는 부서면 null
--    attendance_rate : 출석한 모임 수 / 등록일 이후 소속 부서 모임 수 x 100
create or replace view public.student_summary
with (security_invoker = true) as
select
  s.*,
  d.name        as department_name,
  d.uses_talent,
  c.name        as class_name,
  case when d.uses_talent then
    coalesce((select sum(a.talent) from public.attendance a where a.student_id = s.id), 0)
    + coalesce((select sum(t.amount) from public.talent_adjustments t where t.student_id = s.id), 0)
  end as total_talents,
  p.present_count,
  round(100.0 * p.present_count / nullif(h.held_count, 0), 2) as attendance_rate
from public.students s
left join public.departments d on d.id = s.department_id
left join public.classes c on c.id = s.class_id
cross join lateral (
  select count(*) as present_count
  from public.attendance a
  join public.services sv on sv.id = a.service_id and sv.is_held
  where a.student_id = s.id
) p
cross join lateral (
  select count(*) as held_count
  from public.services sv
  where sv.department_id = s.department_id and sv.is_held
    and sv.date >= s.registered_at and sv.date <= current_date
) h;

-- 8. 반별 재적 인원 (출석 인원 탭의 '재적' 열)
create or replace view public.class_roster
with (security_invoker = true) as
select
  c.department_id,
  c.id   as class_id,
  c.name as class_name,
  c.teacher_name,
  c.sort_order,
  (select count(*) from public.students s
     where s.class_id = c.id and s.member_type = 'member' and s.is_active) as enrolled_count
from public.classes c
where c.is_active;

-- 9. 주일별 x 반별 출석 인원 (출석 인원 탭의 날짜 칸)
--    class_id 가 null 인 줄 = 새친구/방문자 (또는 반 미배정 학생)
create or replace view public.class_attendance
with (security_invoker = true) as
select
  sv.department_id,
  sv.date,
  case when s.member_type = 'visitor' then null else s.class_id end as class_id,
  case when s.member_type = 'visitor' then '새친구/방문자'
       else coalesce(c.name, '반 미배정') end                     as class_name,
  count(*) as present_count
from public.attendance a
join public.services sv on sv.id = a.service_id and sv.is_held
join public.students s  on s.id = a.student_id
left join public.classes c on c.id = s.class_id
group by sv.department_id, sv.date,
         case when s.member_type = 'visitor' then null else s.class_id end,
         case when s.member_type = 'visitor' then '새친구/방문자'
              else coalesce(c.name, '반 미배정') end;

-- 10. 보안 (Row Level Security)
--    로그인한 사용자(선생님)만 읽기/쓰기 가능. 비로그인 접근은 전부 차단.
alter table public.departments        enable row level security;
alter table public.classes            enable row level security;
alter table public.students           enable row level security;
alter table public.services           enable row level security;
alter table public.attendance         enable row level security;
alter table public.talent_adjustments enable row level security;

create policy "teachers full access" on public.departments
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.classes
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.students
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.services
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.attendance
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.talent_adjustments
  for all to authenticated using (true) with check (true);
