-- 007: 장기 결석 직접 지정
--
-- 시스템을 처음 쓰기 시작해 출석 기록이 쌓이기 전에는 자동 판정(8주 연속 결석)이 되지 않으므로
-- 서기·교역자·관리자가 장기 결석자를 직접 지정할 수 있게 한다.
--
-- long_absent_since: 직접 지정한 날. null 이면 지정 안 함.
--   지정한 날 다음 주일부터 원래 규칙대로 계산한다
--   (8주 안에 4번 출석하면 자동 해제, 다시 8주 연속 결석하면 다시 장기 결석).
--
-- 권한: students 수정 정책("students manage update")이 이미 부서 관리자(서기·교역자·관리자)만
--       허용하므로 교사는 이 칸을 바꿀 수 없다. 별도 정책 추가 없음.

alter table public.students
  add column if not exists long_absent_since date;

alter table public.students
  drop constraint if exists students_long_absent_since_check;
alter table public.students
  add constraint students_long_absent_since_check
  check (long_absent_since is null or long_absent_since <= current_date + 1);

-- student_summary 뷰는 만들 때 s.* 가 펼쳐졌으므로 이 칸은 뷰에 나오지 않는다 (앱은 students 에서 직접 읽음)
