"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addWeeks } from "@/lib/date";
import type { Department } from "@/lib/types";

const WEEKS = 8;

type Row = { date: string; className: string; name: string; reason: string };

/** 홈(교역자 전용): 부서의 최근 8주 결석 사유. DB 규칙상 교역자·담임만 읽을 수 있다 */
export default function AbsenceReasonsCard({ department, latest }: { department: Department; latest: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [r, c] = await Promise.all([
        supabase.from("absence_reasons")
          .select("reason, students(name, class_id), services!inner(date, department_id)")
          .eq("services.department_id", department.id)
          .gte("services.date", addWeeks(latest, -(WEEKS - 1))).lte("services.date", latest),
        supabase.from("classes").select("id, name, sort_order").eq("department_id", department.id),
      ]);
      const err = r.error ?? c.error;
      if (err) { setError(err.message); setRows([]); return; }
      const classes = new Map((c.data ?? []).map((x) => [x.id as number, x.name as string]));
      type One<T> = T | T[] | null;
      const first = <T,>(v: One<T>) => (Array.isArray(v) ? v[0] : v) ?? null;
      type R = { reason: string; students: One<{ name: string; class_id: number | null }>; services: One<{ date: string }> };
      setRows(((r.data ?? []) as R[]).map((x) => {
        const st = first(x.students);
        return {
          date: first(x.services)?.date ?? "",
          className: (st?.class_id != null && classes.get(st.class_id)) || "반 미배정",
          name: st?.name ?? "",
          reason: x.reason,
        };
      }).sort((a, b) => b.date.localeCompare(a.date) || a.className.localeCompare(b.className) || a.name.localeCompare(b.name)));
    })();
  }, [supabase, department.id, latest]);

  return (
    <section className="card">
      <h2>{department.name} 결석 사유 <span className="muted small">최근 {WEEKS}주 · 교역자만 볼 수 있습니다</span></h2>
      {error && <p className="error">{error}</p>}
      {rows == null ? <p>불러오는 중...</p> : rows.length === 0 ? (
        <p className="muted">기록된 결석 사유가 없습니다. 담임 선생님이 출석 체크 화면에서 결석한 학생 옆에 적습니다.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>주일</th><th>반</th><th>이름</th><th>사유</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}><td>{r.date}</td><td>{r.className}</td><td>{r.name}</td><td className="wrap">{r.reason}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">학생별 메모는 학생 명부에서 학생의 <b>메모</b> 버튼으로 볼 수 있습니다.</p>
    </section>
  );
}
