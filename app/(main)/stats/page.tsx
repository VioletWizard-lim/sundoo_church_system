"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useDepartments } from "@/lib/useDepartments";
import DepartmentSelect from "@/components/DepartmentSelect";
import PrintButton from "@/components/PrintButton";
import type { Department } from "@/lib/types";
import { lastSunday } from "@/lib/date";
import { isLongAbsent, loadAbsences, LONG_ABSENCE_WEEKS } from "@/lib/absence";

interface RosterRow { class_id: number; class_name: string; teacher_name: string | null; enrolled_count: number }
interface CountRow { date: string; class_id: number | null; class_name: string; present_count: number }

export default function StatsPage() {
  const { departments, selected, setSelectedId, loading } = useDepartments();
  const [year, setYear] = useState(new Date().getFullYear());

  return (
    <>
      <div className="toolbar">
        <h1>출석 인원</h1>
        <PrintButton />
        <DepartmentSelect departments={departments} selected={selected} onChange={setSelectedId} />
        <label className="inline">
          연도
          <input type="number" className="talent" value={year} onChange={(e) => setYear(Number(e.target.value))} />
        </label>
      </div>
      {loading ? <p>불러오는 중...</p> : selected && (
        <HeadcountTable key={`${selected.id}-${year}`} department={selected} year={year} />
      )}
    </>
  );
}

function HeadcountTable({ department, year }: { department: Department; year: number }) {
  const supabase = useMemo(() => createClient(), []);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [dates, setDates] = useState<string[]>([]);
  const [counts, setCounts] = useState<CountRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [longByClass, setLongByClass] = useState<Map<number, number>>(new Map()); // 반별 장기 결석 인원

  const load = useCallback(async () => {
    // 재적에서 장기 결석자 제외 (현재 기준)
    loadAbsences(supabase, [department.id], lastSunday()).then((abs) => {
      const m = new Map<number, number>();
      for (const a of abs.values()) if (isLongAbsent(a) && a.classId != null) m.set(a.classId, (m.get(a.classId) ?? 0) + 1);
      setLongByClass(m);
    }, () => {});
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const [r, sv, c] = await Promise.all([
      supabase.from("class_roster").select("*").eq("department_id", department.id)
        .order("sort_order").order("class_id"),
      supabase.from("services").select("date").eq("department_id", department.id).eq("is_held", true)
        .gte("date", from).lte("date", to).order("date"),
      supabase.from("class_attendance").select("*").eq("department_id", department.id)
        .gte("date", from).lte("date", to),
    ]);
    const err = r.error ?? sv.error ?? c.error;
    if (err) setError(err.message);
    setRoster((r.data ?? []) as RosterRow[]);
    setDates((sv.data ?? []).map((d) => d.date as string));
    setCounts((c.data ?? []) as CountRow[]);
  }, [supabase, department.id, year]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  const count = (date: string, classId: number | null, name?: string) =>
    counts.find((c) => c.date === date && c.class_id === classId && (name == null || c.class_name === name))
      ?.present_count ?? 0;
  const total = (date: string) => counts.filter((c) => c.date === date).reduce((a, c) => a + c.present_count, 0);
  const enrolledOf = (r: RosterRow) => Math.max(0, r.enrolled_count - (longByClass.get(r.class_id) ?? 0));
  const enrolledTotal = roster.reduce((a, r) => a + enrolledOf(r), 0);

  // 월별 묶음 (표 머리글)
  const months: { month: number; span: number }[] = [];
  for (const d of dates) {
    const m = Number(d.slice(5, 7));
    if (months.at(-1)?.month === m) months.at(-1)!.span++;
    else months.push({ month: m, span: 1 });
  }
  const hasUnassigned = counts.some((c) => c.class_id === null && c.class_name === "반 미배정");

  if (error) return <p className="error">{error}</p>;
  if (dates.length === 0) return <p className="muted">{year}년에 저장된 출석 기록이 없습니다.</p>;

  return (
    <div className="table-wrap">
      <table className="headcount">
        <thead>
          <tr>
            <th rowSpan={2}>반</th><th rowSpan={2}>재적</th>
            {months.map((m) => <th key={m.month} colSpan={m.span}>{m.month}월</th>)}
          </tr>
          <tr>{dates.map((d) => <th key={d}>{Number(d.slice(8))}일</th>)}</tr>
        </thead>
        <tbody>
          {roster.map((r) => (
            <tr key={r.class_id}>
              <td>{r.class_name}</td>
              <td className="num">{enrolledOf(r)}</td>
              {dates.map((d) => <td key={d} className="num">{count(d, r.class_id) || ""}</td>)}
            </tr>
          ))}
          {hasUnassigned && (
            <tr>
              <td>반 미배정</td><td></td>
              {dates.map((d) => <td key={d} className="num">{count(d, null, "반 미배정") || ""}</td>)}
            </tr>
          )}
          <tr>
            <td>새친구/방문자</td><td></td>
            {dates.map((d) => <td key={d} className="num">{count(d, null, "새친구/방문자") || ""}</td>)}
          </tr>
          <tr className="total">
            <td>합계</td>
            <td className="num">{enrolledTotal}</td>
            {dates.map((d) => <td key={d} className="num">{total(d)}</td>)}
          </tr>
        </tbody>
      </table>
      <p className="muted small" style={{ padding: "0 .6rem" }}>재적은 현재 기준이며 장기 결석자({LONG_ABSENCE_WEEKS}주 연속 결석)는 뺐습니다.</p>
    </div>
  );
}
