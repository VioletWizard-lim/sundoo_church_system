import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 장기 결석 규칙
 * - 모임이 있던 주일 기준 8주 연속 결석 → 장기 결석 (재적 인원에서 제외)
 * - 장기 결석 중 다시 출석하면 그날부터 8주 안에 4번 이상 출석 → 해제 (다시 재적)
 *   8주 안에 4번을 못 채우면 그대로 장기 결석, 다음 출석일부터 다시 8주를 센다
 * - 그 반의 출석이 한 명도 입력되지 않은 주는 세지 않는다
 *   (담임이 입력을 빠뜨렸다고 반 전체가 결석으로 잡히지 않게)
 * - 서기·교역자·관리자가 직접 지정할 수 있다 (students.long_absent_since).
 *   지정한 날 이후 주일부터 위 규칙대로 다시 계산한다 (8주 안 4번 출석하면 자동 해제)
 */
export const LONG_ABSENCE_WEEKS = 8;
export const RETURN_WINDOW_WEEKS = 8;
export const RETURN_NEEDED = 4;
/** 계산할 때 거슬러 올라가는 기간 (주) */
const LOOKBACK_WEEKS = 104;

export interface Absence {
  name?: string;              // 학생 이름 (loadAbsences 결과에만)
  classId?: number | null;    // 반 (loadAbsences 결과에만)
  departmentId?: number;      // 부서 (loadAbsences 결과에만)
  longAbsent: boolean;        // 지금 장기 결석 상태인가 (재적에서 제외)
  streak: number;             // 지금까지 연속 결석 주 수
  lastPresent: string | null; // 마지막 출석일
  since: string | null;       // 장기 결석이 된 주일
  returning: { count: number; weeksLeft: number } | null; // 장기 결석 중 복귀 진행 (8주 안 출석 횟수)
  manualSince?: string | null; // 직접 지정한 날 (loadAbsences 결과에만)
}

type StudentLite = {
  id: number; name: string; department_id: number; class_id: number | null; registered_at: string;
  long_absent_since: string | null;
};

/** Supabase 한 번 조회 최대 1000행 제한을 넘는 결과를 나눠서 모두 가져온다 */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

function minusWeeks(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n * 7);
  return d.toISOString().slice(0, 10);
}

/**
 * 학생 한 명의 출석 기록(오래된 순)으로 장기 결석 상태 계산.
 * manualSince 가 있으면 그날 장기 결석으로 지정된 것으로 보고, 그 뒤 주일만 센다.
 */
export function evaluate(weeks: { date: string; present: boolean }[], manualSince: string | null = null): Absence {
  let lastPresent: string | null = weeks.findLast((w) => w.present)?.date ?? null; // 지정 전 기록도 마지막 출석으로 보여 줌
  if (manualSince) weeks = weeks.filter((w) => w.date > manualSince);
  let longAbsent = !!manualSince, streak = 0, since: string | null = manualSince;
  let win: { start: number; count: number } | null = null; // 복귀 확인 기간
  weeks.forEach((w, i) => {
    if (w.present) {
      lastPresent = w.date;
      streak = 0;
      if (longAbsent) {
        if (!win || i - win.start >= RETURN_WINDOW_WEEKS) win = { start: i, count: 0 };
        win.count++;
        if (win.count >= RETURN_NEEDED) { longAbsent = false; since = null; win = null; }
      }
    } else {
      streak++;
      if (win && i - win.start >= RETURN_WINDOW_WEEKS - 1) win = null; // 8주가 지나면 복귀 확인 종료
      if (!longAbsent && streak >= LONG_ABSENCE_WEEKS) { longAbsent = true; since = w.date; }
    }
  });
  const n = weeks.length;
  const w = win as { start: number; count: number } | null;
  const returning = longAbsent && w && n - w.start < RETURN_WINDOW_WEEKS
    ? { count: w.count, weeksLeft: RETURN_WINDOW_WEEKS - (n - w.start) }
    : null;
  return { longAbsent, streak, lastPresent, since, returning };
}

/**
 * 재적 학생별 장기 결석 상태 (기준일까지).
 * DB 권한 규칙이 볼 수 있는 학생만 돌려주므로 교사는 자기 반만 계산된다.
 * 결과에는 연속 결석이 있거나 장기 결석인 학생만 들어 있다.
 */
export async function loadAbsences(
  supabase: SupabaseClient,
  departmentIds: number[],
  untilDate: string,
): Promise<Map<number, Absence>> {
  const result = new Map<number, Absence>();
  if (departmentIds.length === 0) return result;

  const services = await fetchAll<{ id: number; department_id: number; date: string }>((f, t) =>
    supabase.from("services").select("id, department_id, date").in("department_id", departmentIds)
      .eq("is_held", true).gte("date", minusWeeks(untilDate, LOOKBACK_WEEKS)).lte("date", untilDate)
      .order("date").order("id").range(f, t));

  // 모임 기록이 없어도 직접 지정한 장기 결석자는 보여야 하므로 학생은 항상 읽는다
  const [students, attendance] = await Promise.all([
    fetchAll<StudentLite>((f, t) => supabase.from("students")
      .select("id, name, department_id, class_id, registered_at, long_absent_since")
      .in("department_id", departmentIds).eq("member_type", "member").eq("is_active", true)
      .order("id").range(f, t)),
    services.length === 0 ? Promise.resolve([]) : fetchAll<{ student_id: number; service_id: number }>((f, t) => supabase.from("attendance")
      .select("student_id, service_id")
      .in("service_id", services.map((s) => s.id))
      .order("service_id").order("student_id").range(f, t)),
  ]);

  const classOf = new Map(students.map((s) => [s.id, s.class_id ?? null]));
  const present = new Set(attendance.map((a) => `${a.service_id}:${a.student_id}`));
  // 모임마다 출석이 입력된 반 (반 미배정은 null)
  const entered = new Map<number, Set<number | null>>();
  for (const a of attendance) {
    if (!classOf.has(a.student_id)) continue; // 새친구 등
    const set = entered.get(a.service_id) ?? new Set();
    set.add(classOf.get(a.student_id) ?? null);
    entered.set(a.service_id, set);
  }

  for (const st of students) {
    const weeks = services
      .filter((sv) => sv.department_id === st.department_id && sv.date >= st.registered_at
        && entered.get(sv.id)?.has(st.class_id ?? null))
      .map((sv) => ({ date: sv.date, present: present.has(`${sv.id}:${st.id}`) }));
    const manual = st.long_absent_since ?? null;
    const a = evaluate(weeks, manual);
    if (a.longAbsent || a.streak > 0 || manual) {
      result.set(st.id, { ...a, manualSince: manual, name: st.name, classId: st.class_id ?? null, departmentId: st.department_id });
    }
  }
  return result;
}

export const isLongAbsent = (a: Absence | undefined) => !!a?.longAbsent;
/** 장기 결석 전 주의 표시 기준 (연속 결석 주) */
export const WARN_WEEKS = 4;
/** 배지를 보여 줄 학생인가: 장기 결석이거나 4주 이상 연속 결석 */
export const showAbsence = (a: Absence | undefined): a is Absence => !!a && (a.longAbsent || a.streak >= WARN_WEEKS);

/** 화면 표시용 배지 문구 */
export function absenceText(a: Absence) {
  if (!a.longAbsent) return `${a.streak}주 연속 결석`;
  if (a.returning) return `장기 결석 · 복귀 중 ${a.returning.count}/${RETURN_NEEDED}`;
  return "장기 결석";
}

/** 배지 마우스오버 설명 */
export function absenceTitle(a: Absence) {
  const parts = [`연속 결석 ${a.streak}주`];
  if (a.since) parts.push(a.manualSince && a.since === a.manualSince ? `직접 지정: ${a.since}` : `장기 결석 시작: ${a.since}`);
  parts.push(a.lastPresent ? `마지막 출석: ${a.lastPresent}` : "최근 2년 출석 기록 없음");
  if (a.returning) parts.push(`${a.returning.weeksLeft}주 안에 ${RETURN_NEEDED - a.returning.count}번 더 출석하면 해제`);
  return parts.join(" · ");
}
