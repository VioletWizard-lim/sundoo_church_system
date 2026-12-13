-- =========================================================
-- 순두 교회학교 관리 시스템 - 초기 스키마
-- Supabase 대시보드 > SQL Editor 에 붙여넣고 Run
-- =========================================================

-- 1. 학생
create table if not exists public.students (
  id            bigint generated always as identity primary key,
  name          text not null,                                  -- 이름
  gender        text check (gender in ('남', '여')),            -- 성별
  birth_date    date,                                           -- 생년월일
  school        text,                                           -- 학교
  phone         text,                                           -- 연락처
  parent_phone  text,                                           -- 부모 연락처
  address       text,                                           -- 주소
  registered_at date not null default current_date,             -- 등록일 (출석률 계산 기준)
  is_active     boolean not null default true,                  -- 재적 여부
  created_at    timestamptz not null default now()
);

-- 2. 출석 (학생 1명 x 주일 1회 = 1줄)
create table if not exists public.attendance (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references public.students(id) on delete cascade,
  date        date not null,                                    -- 주일 날짜
  status      text not null default 'present'
              check (status in ('present', 'absent')),          -- 출석 / 결석
  created_at  timestamptz not null default now(),
  unique (student_id, date)                                     -- 같은 날 중복 체크 방지
);
create index if not exists attendance_date_idx on public.attendance (date);

-- 3. 달란트 내역 (받으면 +, 쓰면 -)
create table if not exists public.talents (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references public.students(id) on delete cascade,
  date        date not null default current_date,
  amount      integer not null check (amount <> 0),
  reason      text,                                             -- 출석, 암송, 달란트 시장 등
  created_at  timestamptz not null default now()
);
create index if not exists talents_student_idx on public.talents (student_id);

-- 4. 학생별 요약 뷰: 총 달란트, 출석률
--    출석률 = 출석한 주일 수 / (등록일 이후 출석 체크가 있었던 주일 수) x 100
create or replace view public.student_summary
with (security_invoker = true) as
select
  s.*,
  coalesce((select sum(t.amount) from public.talents t where t.student_id = s.id), 0)
    as total_talents,
  (select count(*) from public.attendance a
     where a.student_id = s.id and a.status = 'present')
    as present_count,
  round(
    100.0 * (select count(*) from public.attendance a
               where a.student_id = s.id and a.status = 'present')
    / nullif((select count(distinct a.date) from public.attendance a
                where a.date >= s.registered_at), 0)
  , 2) as attendance_rate
from public.students s;

-- 5. 보안 (Row Level Security)
--    로그인한 사용자(선생님)만 읽기/쓰기 가능. 비로그인 접근은 전부 차단.
alter table public.students   enable row level security;
alter table public.attendance enable row level security;
alter table public.talents    enable row level security;

create policy "teachers full access" on public.students
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.attendance
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.talents
  for all to authenticated using (true) with check (true);
