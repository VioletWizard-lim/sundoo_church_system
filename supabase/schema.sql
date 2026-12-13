-- =========================================================
-- 순두 교회학교 관리 시스템 - 초기 스키마
-- Supabase 대시보드 > SQL Editor 에 붙여넣고 Run
--
-- 시트 구조와의 대응
--   학생 명부 (이름~주소)           -> students
--   주일 날짜 열 (01월 04일 ...)     -> services
--   날짜 칸의 숫자 (그날 받은 달란트) -> attendance.talent  (칸이 있으면 출석)
--   비어있는 칸                     -> 결석 (행 없음)
--   총 달란트 / 출석률               -> student_summary 뷰에서 자동 계산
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

-- 2. 주일(모임) 목록: 시트의 날짜 열에 해당
--    02월 15일처럼 모임이 없던 날은 행을 만들지 않거나 is_held = false 로 두면
--    출석률 계산에서 빠집니다.
create table if not exists public.services (
  date     date primary key,
  is_held  boolean not null default true,
  memo     text
);

-- 3. 출석 + 그날 받은 달란트 (시트의 칸 하나 = 1줄)
--    행이 있으면 출석, 없으면 결석
create table if not exists public.attendance (
  student_id  bigint not null references public.students(id) on delete cascade,
  date        date   not null references public.services(date) on delete cascade,
  talent      integer not null default 7 check (talent >= 0),  -- 그날 받은 달란트
  created_at  timestamptz not null default now(),
  primary key (student_id, date)
);
create index if not exists attendance_date_idx on public.attendance (date);

-- 4. 달란트 사용/조정 (달란트 시장에서 사용 -10, 특별 보너스 +5 등)
create table if not exists public.talent_adjustments (
  id          bigint generated always as identity primary key,
  student_id  bigint not null references public.students(id) on delete cascade,
  date        date not null default current_date,
  amount      integer not null check (amount <> 0),
  reason      text,
  created_at  timestamptz not null default now()
);
create index if not exists talent_adj_student_idx on public.talent_adjustments (student_id);

-- 5. 학생별 요약 뷰: 총 달란트, 출석 횟수, 출석률
--    출석률 = 출석한 주일 수 / 등록일 이후 실제 모임이 있었던 주일 수 x 100
create or replace view public.student_summary
with (security_invoker = true) as
select
  s.*,
  coalesce((select sum(a.talent) from public.attendance a where a.student_id = s.id), 0)
  + coalesce((select sum(t.amount) from public.talent_adjustments t where t.student_id = s.id), 0)
    as total_talents,
  (select count(*) from public.attendance a
     join public.services sv on sv.date = a.date and sv.is_held
     where a.student_id = s.id)
    as present_count,
  round(
    100.0 * (select count(*) from public.attendance a
               join public.services sv on sv.date = a.date and sv.is_held
               where a.student_id = s.id)
    / nullif((select count(*) from public.services sv
                where sv.is_held and sv.date >= s.registered_at
                  and sv.date <= current_date), 0)
  , 2) as attendance_rate
from public.students s;

-- 6. 보안 (Row Level Security)
--    로그인한 사용자(선생님)만 읽기/쓰기 가능. 비로그인 접근은 전부 차단.
alter table public.students           enable row level security;
alter table public.services           enable row level security;
alter table public.attendance         enable row level security;
alter table public.talent_adjustments enable row level security;

create policy "teachers full access" on public.students
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.services
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.attendance
  for all to authenticated using (true) with check (true);
create policy "teachers full access" on public.talent_adjustments
  for all to authenticated using (true) with check (true);
