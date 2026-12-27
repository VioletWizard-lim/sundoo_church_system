"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addWeeks, sundayLabel } from "@/lib/date";
import { absenceText, absenceTitle, isLongAbsent, loadAbsences, type Absence } from "@/lib/absence";
import type { Department } from "@/lib/types";

const WEEKS = 8;

interface RosterRow { class_id: number; class_name: string; teacher_name: string | null; enrolled_count: number }
interface CountRow { date: string; class_id: number | null; class_name: string; present_count: number }

/**
 * 홈: 한 부서의 반별 출석 현황 (관리자·교역자·서기용)
 * - 반마다 최근 8주 출석 인원, 이번 주 출석률, 미입력 여부, 장기 결석 인원
 * - 아래에 장기 결석자 목록
 * 재적 인원에서는 장기 결석자를 뺀다.
 */
export default function ClassBoard({ department, latest, onLoaded }: {
  department: Department; latest: string;
  onLoaded?: (departmentId: number) => void; // 다 불러왔을 때 (인쇄 준비 확인용)
}) {
  const supabase = useMemo(() => createClient(), []);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [counts, setCounts] = useState<CountRow[]>([]);
  const [held, setHeld] = useState<Map<string, boolean>>(new Map()); // 날짜 → 모임 있음 (기록 없으면 없음)
  const [absences, setAbsences] = useState<Map<number, Absence>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const weeks = useMemo(() => Array.from({ length: WEEKS }, (_, i) => addWeeks(latest, i - WEEKS + 1)), [latest]);

  useEffect(() => {
    (async () => {
      const from = weeks[0];
      const [r, c, sv] = await Promise.all([
        supabase.from("class_roster").select("*").eq("department_id", department.id)
          .order("sort_order").order("class_id"),
        supabase.from("class_attendance").select("date, class_id, class_name, present_count")
          .eq("department_id", department.id).gte("date", from).lte("date", latest),
        supabase.from("services").select("date, is_held")
          .eq("department_id", department.id).gte("date", from).lte("date", latest),
      ]);
      const err = r.error ?? c.error ?? sv.error;
      if (err) setError(err.message);
      setRoster((r.data ?? []) as RosterRow[]);
      setCounts((c.data ?? []) as CountRow[]);
      setHeld(new Map((sv.data ?? []).map((s) => [s.date as string, s.is_held as boolean])));
      try {
        setAbsences(await loadAbsences(supabase, [department.id], latest));
      } catch (e) {
        setError((e as Error).message);
      }
      setLoaded(true);
      onLoaded?.(department.id);
    })();
    // onLoaded 는 바뀌어도 다시 불러올 필요가 없음
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, department.id, latest, weeks]);

  if (!loaded) return <section className="card"><p>불러오는 중...</p></section>;

  const long = [...absences.entries()].filter(([, a]) => isLongAbsent(a));
  const longIn = (classId: number | null) => long.filter(([, a]) => (a.classId ?? null) === classId).length;
  const count = (date: string, classId: number | null, name?: string) =>
    counts.find((c) => c.date === date && c.class_id === classId && (name == null || c.class_name === name))?.present_count ?? 0;
  const cell = (date: string, n: number) => {
    if (!held.has(date)) return <span className="muted">-</span>;
    if (!held.get(date)) return <span className="muted">쉼</span>;
    return n;
  };
  const isLatestHeld = held.get(latest) === true;

  const rows = roster.map((r) => {
    const enrolled = Math.max(0, r.enrolled_count - longIn(r.class_id)); // 장기 결석자 제외
    const now = count(latest, r.class_id);
    return { ...r, enrolled, now, rate: enrolled ? Math.round((now / enrolled) * 100) : 0, long: longIn(r.class_id) };
  });
  const unassignedLong = longIn(null);
  const hasUnassigned = counts.some((c) => c.class_id === null && c.class_name === "반 미배정");
  const enrolledTotal = rows.reduce((a, r) => a + r.enrolled, 0);
  const total = (d: string) => counts.filter((c) => c.date === d).reduce((a, c) => a + c.present_count, 0);
  const visitorsNow = count(latest, null, "새친구/방문자");
  const membersNow = total(latest) - visitorsNow;
  const notEntered = isLatestHeld ? rows.filter((r) => r.now === 0 && r.enrolled > 0).length : 0;
  const className = (id: number | null | undefined) => roster.find((r) => r.class_id === id)?.class_name ?? "반 미배정";

  return (
    <section className="card">
      <div className="card-head">
        <h2>{department.name} 반별 출석 <span className="muted small">{sundayLabel(latest)}</span></h2>
        {isLatestHeld && (notEntered > 0
          ? <span className="badge required">미입력 {notEntered}개 반</span>
          : <span className="badge">모든 반 입력</span>)}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="table-wrap">
        <table className="headcount class-board">
          <thead>
            <tr>
              <th>반</th><th>담임</th><th>재적</th>
              {weeks.map((w) => (
                <th key={w} title={sundayLabel(w)} className={w === latest ? "this-week" : undefined}>
                  {Number(w.slice(5, 7))}/{Number(w.slice(8))}
                </th>
              ))}
              <th>이번 주</th><th>장기 결석</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.class_id}>
                <td>{r.class_name}</td>
                <td>{r.teacher_name ?? <span className="muted">-</span>}</td>
                <td className="num">{r.enrolled}</td>
                {weeks.map((w) => (
                  <td key={w} className={`num${w === latest ? " this-week" : ""}`}>
                    {w === latest && isLatestHeld && r.now === 0 && r.enrolled > 0
                      ? <span className="badge required">미입력</span>
                      : cell(w, count(w, r.class_id))}
                  </td>
                ))}
                <td className="num">{isLatestHeld && r.now > 0 ? `${r.rate}%` : <span className="muted">-</span>}</td>
                <td className="num">{r.long || ""}</td>
              </tr>
            ))}
            {(hasUnassigned || unassignedLong > 0) && (
              <tr>
                <td>반 미배정</td><td></td><td></td>
                {weeks.map((w) => <td key={w} className="num">{cell(w, count(w, null, "반 미배정"))}</td>)}
                <td></td><td className="num">{unassignedLong || ""}</td>
              </tr>
            )}
            <tr>
              <td>새친구/방문자</td><td></td><td></td>
              {weeks.map((w) => <td key={w} className="num">{cell(w, count(w, null, "새친구/방문자"))}</td>)}
              <td></td><td></td>
            </tr>
            <tr className="total">
              <td>합계</td><td></td>
              <td className="num">{enrolledTotal}</td>
              {weeks.map((w) => <td key={w} className="num">{cell(w, total(w))}</td>)}
              <td className="num">{isLatestHeld && enrolledTotal ? `${Math.round((membersNow / enrolledTotal) * 100)}%` : "-"}</td>
              <td className="num">{long.length || ""}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted small">
        재적에서 장기 결석자는 뺐습니다. - 는 아직 입력하지 않은 주, 쉼은 모임이 없던 주입니다.
        이번 주 출석률은 반 학생 출석 / 재적입니다.
      </p>

      {long.length > 0 && (
        <div className="no-print">{/* 인쇄할 때는 장기 결석자 목록을 뺀다 */}
          <h3>장기 결석자 ({long.length}명)</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>이름</th><th>반</th><th>상태</th><th>장기 결석 시작</th><th>마지막 출석</th></tr></thead>
              <tbody>
                {long
                  .sort(([, a], [, b]) => className(a.classId).localeCompare(className(b.classId)) || (a.name ?? "").localeCompare(b.name ?? ""))
                  .map(([id, a]) => (
                    <tr key={id}>
                      <td>{a.name}</td>
                      <td>{className(a.classId)}</td>
                      <td><span className="badge absent" title={absenceTitle(a)}>{absenceText(a)}</span></td>
                      <td>{a.since ?? "-"}</td>
                      <td>{a.lastPresent ?? <span className="muted">최근 2년 없음</span>}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
