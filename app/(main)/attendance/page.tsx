"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useDepartments } from "@/lib/useDepartments";
import { useMe } from "@/lib/useMe";
import DepartmentSelect from "@/components/DepartmentSelect";
import PrintButton from "@/components/PrintButton";
import { studentLabels } from "@/lib/names";
import { isLongAbsent, loadAbsences, type Absence } from "@/lib/absence";
import AbsenceBadge from "@/components/AbsenceBadge";
import { addWeeks, lastSunday, recentSundays, sundayLabel } from "@/lib/date";
import type { ClassRow, Department, Service, Student } from "@/lib/types";

type Mark = { present: boolean; talent: string };

export default function AttendancePage() {
  const { departments, selected, setSelectedId, loading } = useDepartments();
  const { me, canManage, isPastorOf, isViewOnly, loading: meLoading } = useMe();
  // 날짜는 브라우저에서 정한다 (서버에서 미리 만든 화면의 날짜가 남지 않도록)
  const [date, setDate] = useState<string | null>(null);
  const [sundays, setSundays] = useState<string[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 오늘 날짜는 브라우저에서만 알 수 있음
    setDate(lastSunday());
    setSundays(recentSundays());
  }, []);

  return (
    <>
      <div className="toolbar">
        <h1>출석 체크</h1>
        <PrintButton />
        <DepartmentSelect departments={departments} selected={selected} onChange={setSelectedId} />
        {date && (
          <span className="inline">
            <button className="secondary" aria-label="이전 주일" disabled={date === sundays.at(-1)}
              onClick={() => setDate(addWeeks(date, -1))}>◀</button>
            <select value={date} onChange={(e) => setDate(e.target.value)} aria-label="주일 선택">
              {sundays.map((d) => <option key={d} value={d}>{sundayLabel(d)}</option>)}
            </select>
            <button className="secondary" aria-label="다음 주일" disabled={date === sundays[0]}
              onClick={() => setDate(addWeeks(date, 1))}>▶</button>
          </span>
        )}
      </div>
      {loading || meLoading || !date ? <p>불러오는 중...</p> : selected && (
        <AttendanceSheet key={`${selected.id}-${date}`} department={selected} date={date}
          canManage={canManage(selected.id)} myUserId={me?.user_id ?? null} isPastor={isPastorOf(selected.id)}
          viewOnly={isViewOnly(selected.id)} />
      )}
    </>
  );
}

/**
 * canManage: 관리자·교역자·서기 → 부서 전체, 새친구 추가, '모임 없음' 설정
 * 그 외(교사)  → 담임 반 학생만 (DB 가 담임 반 학생만 돌려주고, 다른 학생 기록도 막음)
 */
function AttendanceSheet({ department, date, canManage, myUserId, isPastor, viewOnly }: {
  department: Department; date: string; canManage: boolean;
  myUserId: string | null; // 담임 반 학생의 결석 사유를 쓸 수 있는지 판단용
  isPastor: boolean;        // 교역자: 결석 사유를 읽기만
  viewOnly: boolean;        // 교육목사가 다른 부서를 볼 때: 보기만 (DB 도 쓰기를 막음)
}) {
  const supabase = useMemo(() => createClient(), []);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [marks, setMarks] = useState<Record<number, Mark>>({});
  const [notHeld, setNotHeld] = useState(false);
  const [visitorName, setVisitorName] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "saved" | "dirty">("loading");
  const [error, setError] = useState<string | null>(null);
  // 이 주일 전까지의 연속 결석 (장기 결석 표시용)
  const [absences, setAbsences] = useState<Map<number, Absence>>(new Map());
  // 결석 사유 (담임 작성, 담임·교역자만 보임). saved: DB 에 저장된 값, reasons: 화면의 값
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [savedReasons, setSavedReasons] = useState<Record<number, string>>({});
  useEffect(() => {
    loadAbsences(supabase, [department.id], addWeeks(date, -1)).then(setAbsences, () => {});
  }, [supabase, department.id, date]);

  const defaultTalent = String(department.default_talent);

  // 저장하지 않고 창을 닫거나 새로고침하면 브라우저가 한 번 더 물어봄
  useEffect(() => {
    if (status !== "dirty") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  const load = useCallback(async () => {
    const [c, s, sv] = await Promise.all([
      supabase.from("classes").select("*").eq("department_id", department.id)
        .eq("is_active", true).order("sort_order").order("id"),
      supabase.from("students").select("*").eq("department_id", department.id)
        .eq("is_active", true).order("name"),
      supabase.from("services").select("*").eq("department_id", department.id)
        .eq("date", date).maybeSingle(),
    ]);
    const err = c.error ?? s.error ?? sv.error;
    if (err) { setError(err.message); return; }

    const service = sv.data as Service | null;
    const attended: Record<number, number | null> = {};
    if (service) {
      const a = await supabase.from("attendance").select("student_id, talent")
        .eq("service_id", service.id);
      if (a.error) { setError(a.error.message); return; }
      for (const row of a.data) attended[row.student_id] = row.talent;
    }
    // 결석 사유: DB 가 담임 반(교사) 또는 부서 전체(교역자)만 돌려주고, 나머지는 빈 목록
    const rs: Record<number, string> = {};
    if (service) {
      const r = await supabase.from("absence_reasons").select("student_id, reason").eq("service_id", service.id);
      if (!r.error) for (const row of r.data) rs[row.student_id] = row.reason;
    }
    setReasons(rs);
    setSavedReasons(rs);

    const list = (s.data ?? []) as Student[];
    const next: Record<number, Mark> = {};
    for (const st of list) {
      const has = st.id in attended;
      next[st.id] = {
        present: has,
        talent: has && attended[st.id] != null ? String(attended[st.id]) : defaultTalent,
      };
    }
    setClasses((c.data ?? []) as ClassRow[]);
    setStudents(list);
    setMarks(next);
    setNotHeld(service ? !service.is_held : false);
    setStatus(service ? "saved" : "ready");
  }, [supabase, department.id, date, defaultTalent]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  function update(id: number, patch: Partial<Mark>) {
    if (viewOnly) return;
    setMarks((m) => ({ ...m, [id]: { ...m[id], ...patch } }));
    setStatus("dirty");
  }

  async function save() {
    setStatus("saving");
    setError(null);
    const serviceId = await ensureService();
    if (serviceId == null) { setStatus("dirty"); return; }

    const presentIds = notHeld ? [] : students.filter((s) => marks[s.id]?.present).map((s) => s.id);
    if (presentIds.length > 0) {
      const rows = presentIds.map((id) => ({
        student_id: id,
        service_id: serviceId,
        talent: department.uses_talent ? Math.max(0, Number(marks[id].talent) || 0) : null,
      }));
      const up = await supabase.from("attendance").upsert(rows, { onConflict: "student_id,service_id" });
      if (up.error) { setError(up.error.message); setStatus("dirty"); return; }
    }
    let del = supabase.from("attendance").delete().eq("service_id", serviceId);
    if (presentIds.length > 0) del = del.not("student_id", "in", `(${presentIds.join(",")})`);
    const d = await del;
    if (d.error) { setError(d.error.message); setStatus("dirty"); return; }
    if (!(await saveReasons(serviceId))) { setStatus("dirty"); return; }
    setStatus("saved");
  }

  /** 내가 담임인 반 학생인가 (결석 사유 작성 가능) */
  const isMyStudent = (st: Student) =>
    !!myUserId && st.member_type === "member" && classes.find((c) => c.id === st.class_id)?.teacher_user_id === myUserId;

  /** 결석 사유 저장: 담임 반 학생만. 출석했거나 비운 사유는 지운다 */
  async function saveReasons(serviceId: number): Promise<boolean> {
    const mine = students.filter(isMyStudent);
    const upserts = mine
      .filter((st) => !marks[st.id]?.present && !notHeld && (reasons[st.id] ?? "").trim())
      .filter((st) => reasons[st.id].trim() !== savedReasons[st.id])
      .map((st) => ({ student_id: st.id, service_id: serviceId, reason: reasons[st.id].trim().slice(0, 500), written_by: myUserId! }));
    const removes = mine
      .filter((st) => savedReasons[st.id] && (marks[st.id]?.present || notHeld || !(reasons[st.id] ?? "").trim()))
      .map((st) => st.id);
    if (upserts.length) {
      const up = await supabase.from("absence_reasons").upsert(upserts, { onConflict: "student_id,service_id" });
      if (up.error) { setError(`결석 사유 저장 실패: ${up.error.message}`); return false; }
    }
    if (removes.length) {
      const del = await supabase.from("absence_reasons").delete().eq("service_id", serviceId).in("student_id", removes);
      if (del.error) { setError(`결석 사유 저장 실패: ${del.error.message}`); return false; }
    }
    const next: Record<number, string> = { ...savedReasons };
    for (const u of upserts) next[u.student_id] = u.reason;
    for (const id of removes) delete next[id];
    setSavedReasons(next);
    return true;
  }

  /** 이 주일의 모임 기록을 찾거나 만든다. 교사는 '모임 있음'으로 새로 만들기만 가능 */
  async function ensureService(): Promise<number | null> {
    if (canManage) {
      const sv = await supabase.from("services")
        .upsert({ department_id: department.id, date, is_held: !notHeld }, { onConflict: "department_id,date" })
        .select().single();
      if (sv.error) { setError(sv.error.message); return null; }
      return (sv.data as Service).id;
    }
    const find = () => supabase.from("services").select("id")
      .eq("department_id", department.id).eq("date", date).maybeSingle();
    const found = await find();
    if (found.error) { setError(found.error.message); return null; }
    if (found.data) return found.data.id as number;
    const ins = await supabase.from("services")
      .insert({ department_id: department.id, date, is_held: true }).select("id").single();
    if (!ins.error) return ins.data.id as number;
    // 같은 순간 다른 선생님이 먼저 만들었으면 그것을 사용
    const again = await find();
    if (again.data) return again.data.id as number;
    setError(ins.error.message);
    return null;
  }

  async function addVisitor(e: React.FormEvent) {
    e.preventDefault();
    const name = visitorName.trim();
    if (!name) return;
    if (students.some((s) => s.name === name) &&
        !confirm(`'${name}' 이름의 학생이 이미 있습니다.\n동명이인(다른 사람)이면 [확인]을 눌러 새로 추가하세요.\n같은 학생이면 [취소]를 누르고 명단에서 체크해 주세요.`)) return;
    const { data, error } = await supabase.from("students")
      .insert({ department_id: department.id, member_type: "visitor", name, registered_at: date })
      .select().single();
    if (error) { setError(error.message); return; }
    const st = data as Student;
    setStudents((list) => [...list, st]);
    setMarks((m) => ({ ...m, [st.id]: { present: true, talent: defaultTalent } }));
    setVisitorName("");
    setStatus("dirty");
  }

  if (status === "loading") return error ? <p className="error">{error}</p> : <p>불러오는 중...</p>;

  const members = students.filter((s) => s.member_type === "member");
  const labels = studentLabels(students, classes); // 동명이인이면 반·생년월일을 붙여 표시
  const groups: { key: string; title: string; list: Student[] }[] = [
    ...classes.map((c) => ({
      key: `c${c.id}`,
      title: c.teacher_name ? `${c.name} (${c.teacher_name} 선생님)` : c.name,
      list: members.filter((s) => s.class_id === c.id),
    })),
    {
      key: "none",
      title: "반 미배정",
      list: members.filter((s) => !classes.some((c) => c.id === s.class_id)),
    },
    { key: "visitor", title: "새친구 / 방문자", list: students.filter((s) => s.member_type === "visitor") },
  ].filter((g) => g.list.length > 0 || (g.key === "visitor" && canManage)); // 새친구 칸은 관리자·교역자·서기만

  const presentCount = students.filter((s) => marks[s.id]?.present).length;
  // 재적: 장기 결석자는 재적 인원에서 제외 (해제되면 다시 포함)
  const enrolled = members.filter((s) => !isLongAbsent(absences.get(s.id)));
  const longAbsent = members.filter((s) => isLongAbsent(absences.get(s.id)));
  const memberPresent = enrolled.filter((s) => marks[s.id]?.present).length;
  const longAbsentPresent = longAbsent.filter((s) => marks[s.id]?.present).length;
  const visitorPresent = presentCount - memberPresent - longAbsentPresent;
  const rate = enrolled.length ? Math.round((memberPresent / enrolled.length) * 100) : 0;

  return (
    <>
      <div className="toolbar">
        <strong>{sundayLabel(date)}</strong>
        {canManage ? (
          <label className="inline">
            <input type="checkbox" checked={notHeld}
              onChange={(e) => { setNotHeld(e.target.checked); setStatus("dirty"); }} />
            이 날은 모임 없음 (출석률 계산에서 제외)
          </label>
        ) : notHeld && <span className="muted">이 날은 모임 없음으로 정해져 있습니다.</span>}
      </div>
      {viewOnly && <p className="notice">교육목사 권한으로 보는 중입니다. 이 부서의 출석은 볼 수만 있습니다.</p>}
      {!canManage && !viewOnly && classes.length === 0 && (
        <p className="notice">담임으로 지정된 반이 없습니다. 서기나 교역자에게 반 담임 지정을 요청해 주세요.</p>
      )}

      {/* 저장 막대: 화면 위쪽 오른쪽에 붙어 있음 (아래로 내려도 보임) */}
      {!viewOnly && <div className="save-bar">
        {!notHeld && <strong>전체 출석 {presentCount}명</strong>}
        <span className={status === "dirty" ? "unsaved" : "muted"}>
          {status === "saved" ? "✓ 저장됨" : status === "saving" ? "저장 중..." : status === "dirty" ? "⚠ 저장 안 됨" : ""}
        </span>
        <button className={status === "dirty" ? "save-btn pulse" : "save-btn"} onClick={save} disabled={status === "saving"}>
          {status === "saving" ? "저장 중..." : "출석 저장"}
        </button>
      </div>}

      {!notHeld && (
        <div className="summary">
          <div className="summary-main">
            <span className="label">전체 출석</span>
            <span className="value">{presentCount}<small>명</small></span>
          </div>
          <div>
            <span className="label">재적 출석</span>
            <span className="value">{memberPresent}<small> / {enrolled.length}명 ({rate}%)</small></span>
          </div>
          {longAbsent.length > 0 && (
            <div className="no-print">
              <span className="label">장기 결석자</span>
              <span className="value">{longAbsentPresent}<small> / {longAbsent.length}명 출석</small></span>
            </div>
          )}
          <div>
            <span className="label">새친구/방문자</span>
            <span className="value">{visitorPresent}<small>명</small></span>
          </div>
        </div>
      )}

      {error && <p className="error">{error}</p>}

      {!notHeld && groups.map((g) => (
        <section key={g.key} className="card">
          <h2>
            {g.title}
            <span className="muted"> {g.list.filter((s) => marks[s.id]?.present).length}/{g.list.length}</span>
          </h2>
          <ul className="attendance-list">
            {g.list.map((s) => {
              const m = marks[s.id];
              return (
                <li key={s.id} className={[m?.present ? "present" : "", !m?.present && isLongAbsent(absences.get(s.id)) ? "no-print" : ""].join(" ").trim() || undefined}>
                  <label className="inline grow">
                    <input type="checkbox" checked={!!m?.present} disabled={viewOnly}
                      onChange={(e) => update(s.id, { present: e.target.checked })} />
                    {labels.get(s.id) ?? s.name}
                    <AbsenceBadge a={absences.get(s.id)} />
                  </label>
                  {department.uses_talent && (
                    <input type="number" min={0} className="talent" disabled={!m?.present || viewOnly}
                      value={m?.talent ?? ""} aria-label={`${labels.get(s.id) ?? s.name} 달란트`}
                      onChange={(e) => update(s.id, { talent: e.target.value })} />
                  )}
                  {/* 결석 사유: 담임은 입력, 교역자는 읽기만 */}
                  {!m?.present && isMyStudent(s) && (
                    <input className="reason" placeholder="결석 사유 (담임·교역자만 보임)" maxLength={500}
                      value={reasons[s.id] ?? ""} aria-label={`${labels.get(s.id) ?? s.name} 결석 사유`}
                      onChange={(e) => { setReasons((r) => ({ ...r, [s.id]: e.target.value })); setStatus("dirty"); }} />
                  )}
                  {!m?.present && !isMyStudent(s) && isPastor && savedReasons[s.id] && (
                    <div className="reason-view">사유: {savedReasons[s.id]}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {g.key === "visitor" && canManage && (
            <form onSubmit={addVisitor} className="inline">
              <input placeholder="새친구 이름" value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)} />
              <button type="submit" className="secondary">추가</button>
            </form>
          )}
        </section>
      ))}

    </>
  );
}
