"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { useDepartments } from "@/lib/useDepartments";
import { useMe } from "@/lib/useMe";
import DepartmentSelect from "@/components/DepartmentSelect";
import PrintButton from "@/components/PrintButton";
import BulkImport from "@/components/BulkImport";
import StudentNotes from "@/components/StudentNotes";
import { lastSunday, toYmd } from "@/lib/date";
import { isLongAbsent, loadAbsences, LONG_ABSENCE_WEEKS, RETURN_NEEDED, RETURN_WINDOW_WEEKS, type Absence } from "@/lib/absence";
import AbsenceBadge from "@/components/AbsenceBadge";
import type { ClassRow, Department, Student, StudentSummary } from "@/lib/types";

/** 한 페이지에 보여 줄 학생 수 */
const PAGE_SIZE = 20;

/** 반 필터 값: 'all' 전체, 'none' 반 미배정, 'visitor' 새친구, 'absent' 장기 결석, 숫자는 반 id */
type ClassFilter = "all" | "none" | "visitor" | "absent" | number;

export default function StudentsPage() {
  const { departments, selected, setSelectedId, loading } = useDepartments();
  const { me, canManage, isPastorOf, isViewOnly, loading: meLoading } = useMe();

  return (
    <>
      <div className="toolbar">
        <h1>학생 명부</h1>
        <DepartmentSelect departments={departments} selected={selected} onChange={setSelectedId} />
        <PrintButton />
      </div>
      {selected && isViewOnly(selected.id) && (
        <p className="notice">교육목사 권한으로 보는 중입니다. 이 부서의 학생 명부는 볼 수만 있습니다.</p>
      )}
      {loading || meLoading ? <p>불러오는 중...</p> : selected && (
        <StudentList key={selected.id} department={selected} canManage={canManage(selected.id)}
          myUserId={me?.user_id ?? null} isPastor={isPastorOf(selected.id)} />
      )}
    </>
  );
}

type FormState = Omit<Student, "id" | "department_id">;

const EMPTY_FORM: FormState = {
  class_id: null, member_type: "member", name: "", gender: null, birth_date: null, school: null,
  phone: null, parent_phone: null, address: null, registered_at: toYmd(new Date()), is_active: true,
};

/** 수정 가능한 칸만 골라낸다 (계산 값, id 등은 저장하지 않음) */
function toForm(r: StudentSummary): FormState {
  return Object.fromEntries(
    (Object.keys(EMPTY_FORM) as (keyof FormState)[]).map((k) => [k, r[k]]),
  ) as FormState;
}

function StudentList({ department, canManage, myUserId, isPastor }: {
  department: Department; canManage: boolean;
  myUserId: string | null; // 담임 반 학생이면 메모 작성 가능
  isPastor: boolean;        // 교역자: 메모·결석 사유 읽기
}) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<StudentSummary[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState<ClassFilter>("all");
  const [page, setPage] = useState(1);
  // 인쇄할 때는 페이지를 나누지 않고 지금 걸러진 학생을 모두 보여 줌
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const formRef = useRef<HTMLFormElement>(null);
  const notesRef = useRef<HTMLDivElement>(null);
  const [notesFor, setNotesFor] = useState<StudentSummary | null>(null); // 메모를 보고 있는 학생
  // longAbsent: '장기 결석자로 지정' 체크 상태, manualActive: 이미 직접 지정되어 있고 아직 해제되지 않음
  const [editing, setEditing] = useState<{ id: number | null; form: FormState; longAbsent: boolean; manualActive: boolean } | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [absences, setAbsences] = useState<Map<number, Absence>>(new Map());

  const load = useCallback(async () => {
    // 장기 결석 계산 (실패해도 명부는 보이게)
    loadAbsences(supabase, [department.id], lastSunday()).then(setAbsences, () => setAbsences(new Map()));
    const [s, c] = await Promise.all([
      supabase.from("student_summary").select("*").eq("department_id", department.id).order("name"),
      supabase.from("classes").select("*").eq("department_id", department.id).order("sort_order").order("id"),
    ]);
    if (s.error || c.error) setError((s.error ?? c.error)!.message);
    setRows((s.data ?? []) as StudentSummary[]);
    setClasses((c.data ?? []) as ClassRow[]);
  }, [supabase, department.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const f = editing.form;
    const sameName = rows.filter((r) => r.name === f.name.trim() && r.id !== editing.id);
    if (sameName.length > 0) {
      const who = sameName.map((r) => `${r.class_name ?? (r.member_type === "visitor" ? "새친구" : "반 미배정")}${r.birth_date ? `, ${r.birth_date}` : ""}`).join(" / ");
      if (!confirm(`'${f.name.trim()}' 이름의 학생이 이미 있습니다 (${who}).\n동명이인이면 [확인]을 눌러 저장하세요. 구분을 위해 생년월일 입력을 권장합니다.`)) return;
    }
    // 장기 결석 직접 지정: 새로 체크하면 오늘 날짜, 체크를 풀면 지정 해제, 그대로면 날짜 유지
    const manual: { long_absent_since?: string | null } = {};
    const isMember = f.member_type === "member";
    if (isMember && editing.longAbsent && !editing.manualActive) manual.long_absent_since = toYmd(new Date());
    else if ((!isMember || !editing.longAbsent) && editing.manualActive) manual.long_absent_since = null;
    const payload = {
      ...f,
      ...manual,
      name: f.name.trim(),
      class_id: f.member_type === "visitor" ? null : f.class_id,
      department_id: department.id,
    };
    const { error } = editing.id == null
      ? await supabase.from("students").insert(payload)
      : await supabase.from("students").update(payload).eq("id", editing.id);
    if (error) return setError(error.message);
    setError(null);
    setEditing(null);
    load();
  }

  async function remove(s: StudentSummary) {
    if (!confirm(`${s.name} 학생을 완전히 삭제할까요?\n출석과 달란트 기록도 모두 삭제되며 되돌릴 수 없습니다.\n(졸업·이사라면 삭제 대신 '재적 아님'으로 바꾸는 것을 권장합니다.)`)) return;
    const { error } = await supabase.from("students").delete().eq("id", s.id);
    setError(error ? error.message : null);
    setEditing(null);
    load();
  }

  async function adjustTalent(s: StudentSummary) {
    const amount = Number(prompt(`${s.name}: 달란트 증감 (사용은 -10, 보너스는 5 처럼 입력)`));
    if (!amount || !Number.isInteger(amount)) return;
    const reason = prompt("사유 (예: 달란트 시장, 성경 암송)") ?? "";
    const { error } = await supabase.from("talent_adjustments")
      .insert({ student_id: s.id, amount, reason: reason.trim() || null });
    setError(error ? error.message : null);
    load();
  }

  const nameCount = new Map<string, number>();
  for (const r of rows) nameCount.set(r.name, (nameCount.get(r.name) ?? 0) + 1);

  const matchClass = (r: StudentSummary, f: ClassFilter) =>
    f === "all" ? true
      : f === "absent" ? isLongAbsent(absences.get(r.id))
      : f === "visitor" ? r.member_type === "visitor"
      : f === "none" ? r.member_type !== "visitor" && r.class_id == null
      : r.member_type !== "visitor" && r.class_id === f;
  const visible = rows.filter((r) => (showInactive || r.is_active) && r.name.includes(search.trim()));
  const countOf = (f: ClassFilter) => visible.filter((r) => matchClass(r, f)).length;
  const filtered = visible.filter((r) => matchClass(r, classFilter));
  const classOrder = (r: StudentSummary) =>
    r.member_type === "visitor" ? 1e9 : classes.findIndex((c) => c.id === r.class_id) + (r.class_id ? 0 : 1e8);
  filtered.sort((a, b) => classOrder(a) - classOrder(b) || a.name.localeCompare(b.name));

  // 페이지 나누기
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const curPage = Math.min(page, pageCount);
  const pageRows = printing ? filtered : filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);
  const filterOptions: { value: ClassFilter; label: string }[] = [
    { value: "all", label: "전체" },
    ...classes.map((c) => ({ value: c.id as ClassFilter, label: c.name })),
    ...(countOf("none") > 0 ? [{ value: "none" as const, label: "반 미배정" }] : []),
    ...(countOf("visitor") > 0 ? [{ value: "visitor" as const, label: "새친구" }] : []),
    ...(countOf("absent") > 0 ? [{ value: "absent" as const, label: "장기 결석" }] : []),
  ];

  // 수정 버튼을 누르면 위쪽 입력 칸으로 이동
  /** 내가 담임인 반 학생인가 */
  const isMyStudent = (r: StudentSummary) =>
    !!myUserId && r.member_type === "member" && classes.find((c) => c.id === r.class_id)?.teacher_user_id === myUserId;

  function openNotes(r: StudentSummary) {
    setEditing(null);
    setImporting(false);
    setNotesFor(r);
    requestAnimationFrame(() => notesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  function startEdit(r: StudentSummary) {
    setNotesFor(null);
    setImporting(false);
    const a = absences.get(r.id);
    const manualActive = !!a?.manualSince && a.longAbsent && a.since === a.manualSince; // 직접 지정 상태가 아직 이어지는 중
    setEditing({ id: r.id, form: toForm(r), longAbsent: manualActive, manualActive });
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setEditing((ed) => ed && { ...ed, form: { ...ed.form, [k]: v } });
  const text = (v: string) => (v.trim() === "" ? null : v);

  return (
    <>
      <div className="toolbar">
        <input placeholder="이름 검색" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <label className="inline">
          <input type="checkbox" checked={showInactive} onChange={(e) => { setShowInactive(e.target.checked); setPage(1); }} />
          재적 아닌 학생도 보기
        </label>
        {canManage && <button onClick={() => { setImporting(false); setEditing({ id: null, form: { ...EMPTY_FORM }, longAbsent: false, manualActive: false }); }}>학생 추가</button>}
        {canManage && <button className="secondary" onClick={() => { setEditing(null); setNotice(null); setImporting(true); }}>일괄 등록</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}

      {importing && canManage && (
        <BulkImport department={department} classes={classes} existing={rows}
          onClose={() => setImporting(false)}
          onDone={(n) => { setImporting(false); setNotice(`학생 ${n}명을 등록했습니다.`); load(); }} />
      )}

      {notesFor && myUserId && (
        <div ref={notesRef}>
          <StudentNotes key={notesFor.id} studentId={notesFor.id} studentName={notesFor.name}
            myUserId={myUserId} canWrite={isMyStudent(notesFor)} onClose={() => setNotesFor(null)} />
        </div>
      )}

      {editing && (
        <form ref={formRef} onSubmit={save} className="card grid-form">
          <div className="card-head">
            <h2>{editing.id == null ? "학생 추가" : "학생 정보 수정"}</h2>
            <button type="button" className="close-x" onClick={() => setEditing(null)} aria-label="닫기" title="닫기">×</button>
          </div>
          <label>이름<input value={editing.form.name} onChange={(e) => set("name", e.target.value)} required /></label>
          <label>구분
            <select value={editing.form.member_type} onChange={(e) => set("member_type", e.target.value as Student["member_type"])}>
              <option value="member">재적</option>
              <option value="visitor">새친구/방문자</option>
            </select>
          </label>
          <label>반
            <select value={editing.form.class_id ?? ""} disabled={editing.form.member_type === "visitor"}
              onChange={(e) => set("class_id", e.target.value ? Number(e.target.value) : null)}>
              <option value="">반 미배정</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>성별
            <select value={editing.form.gender ?? ""} onChange={(e) => set("gender", (e.target.value || null) as Student["gender"])}>
              <option value="">-</option><option value="남">남</option><option value="여">여</option>
            </select>
          </label>
          <label>생년월일<input type="date" value={editing.form.birth_date ?? ""} onChange={(e) => set("birth_date", e.target.value || null)} /></label>
          <label>학교<input value={editing.form.school ?? ""} onChange={(e) => set("school", text(e.target.value))} /></label>
          <label>연락처<input type="tel" value={editing.form.phone ?? ""} onChange={(e) => set("phone", text(e.target.value))} /></label>
          <label>부모 연락처<input type="tel" value={editing.form.parent_phone ?? ""} onChange={(e) => set("parent_phone", text(e.target.value))} /></label>
          <label className="wide">주소<input value={editing.form.address ?? ""} onChange={(e) => set("address", text(e.target.value))} /></label>
          <label>등록일<input type="date" value={editing.form.registered_at} onChange={(e) => set("registered_at", e.target.value)} required /></label>
          <label className="inline">
            <input type="checkbox" checked={editing.form.is_active} onChange={(e) => set("is_active", e.target.checked)} />
            재적 중 (졸업·이사 시 해제)
          </label>
          {editing.form.member_type === "member" && (() => {
            const a = editing.id != null ? absences.get(editing.id) : undefined;
            const autoLong = !!a?.longAbsent && !editing.manualActive; // 출석 기록으로 자동 판정된 장기 결석
            return (
              <div className="wide">
                <label className="inline">
                  <input type="checkbox" checked={autoLong || editing.longAbsent} disabled={autoLong}
                    onChange={(e) => setEditing((ed) => ed && { ...ed, longAbsent: e.target.checked })} />
                  장기 결석자로 지정
                </label>
                <p className="muted small">
                  {autoLong
                    ? `출석 기록상 ${LONG_ABSENCE_WEEKS}주 연속 결석이라 자동으로 장기 결석입니다. ${RETURN_WINDOW_WEEKS}주 안에 ${RETURN_NEEDED}번 출석하면 자동 해제됩니다.`
                    : editing.manualActive && a?.manualSince
                      ? `${a.manualSince}에 직접 지정됨. 체크를 풀면 바로 해제되고, ${RETURN_WINDOW_WEEKS}주 안에 ${RETURN_NEEDED}번 출석해도 자동 해제됩니다.`
                      : `출석 기록이 쌓이기 전에 쓰세요. 지정하면 재적 인원에서 빠지고, ${RETURN_WINDOW_WEEKS}주 안에 ${RETURN_NEEDED}번 출석하면 자동 해제됩니다.`}
                </p>
              </div>
            );
          })()}
          <div className="wide actions">
            <button type="submit">저장</button>
            <button type="button" className="secondary" onClick={() => setEditing(null)}>취소</button>
            {editing.id != null && (
              <button type="button" className="danger"
                onClick={() => remove(rows.find((r) => r.id === editing.id)!)}>학생 삭제</button>
            )}
          </div>
        </form>
      )}

      <div className="chips" role="tablist" aria-label="반 선택">
        {filterOptions.map((o) => (
          <button key={String(o.value)} role="tab" aria-selected={classFilter === o.value}
            className={classFilter === o.value ? "chip active" : "chip"}
            onClick={() => { setClassFilter(o.value); setPage(1); }}>
            {o.label} <span className="chip-count">{countOf(o.value)}</span>
          </button>
        ))}
      </div>

      <div className="table-wrap">
        <table className="roster">
          <thead>
            <tr>
              <th>반</th><th>이름</th><th></th><th>성별</th><th>생년월일</th><th>학교</th>
              <th>연락처</th><th>주소</th>
              {department.uses_talent && <th>총 달란트</th>}
              <th>출석률</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((r) => (
              <tr key={r.id} className={[
                r.is_active ? "" : "inactive",
                // 인쇄할 때 장기 결석자는 뺀다 ('장기 결석' 반 필터로 볼 때는 인쇄)
                classFilter !== "absent" && r.is_active && isLongAbsent(absences.get(r.id)) ? "no-print" : "",
              ].join(" ").trim() || undefined}>
                <td>{r.member_type === "visitor" ? "새친구" : (r.class_name ?? "-")}</td>
                <td>
                  {r.name}
                  {(nameCount.get(r.name) ?? 0) > 1 && <span className="badge" title="같은 이름의 학생이 있습니다">동명이인</span>}
                  <AbsenceBadge a={r.is_active ? absences.get(r.id) : undefined} />
                </td>
                {/* 수정 버튼은 가로로 밀지 않아도 보이게 이름 바로 옆에 */}
                <td className="actions">
                  {canManage && <button className="secondary" onClick={() => startEdit(r)}>수정</button>}
                  {(isMyStudent(r) || (isPastor && r.member_type === "member")) && (
                    <button className="secondary" onClick={() => openNotes(r)} title="담임·교역자만 볼 수 있습니다">메모</button>
                  )}
                  {department.uses_talent && <button className="secondary" onClick={() => adjustTalent(r)}>달란트 ±</button>}
                </td>
                <td>{r.gender ?? ""}</td>
                <td>{r.birth_date ?? ""}</td>
                <td>{r.school ?? ""}</td>
                <td className="phones">
                  {r.phone && <div>{r.phone}</div>}
                  {r.parent_phone && <div className="muted small">부모 {r.parent_phone}</div>}
                </td>
                <td className="wrap address">{r.address ?? ""}</td>
                {department.uses_talent && <td className="num">{r.total_talents ?? 0}</td>}
                <td className="num">{r.attendance_rate != null ? `${r.attendance_rate}%` : "-"}</td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={11} className="muted">학생이 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>

      {pageCount > 1 && (
        <nav className="pager" aria-label="페이지">
          <button className="secondary" disabled={curPage === 1} onClick={() => setPage(curPage - 1)}>◀ 이전</button>
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
            <button key={n} className={n === curPage ? "" : "secondary"} aria-current={n === curPage ? "page" : undefined}
              onClick={() => setPage(n)}>{n}</button>
          ))}
          <button className="secondary" disabled={curPage === pageCount} onClick={() => setPage(curPage + 1)}>다음 ▶</button>
          <span className="muted small">{filtered.length}명 중 {(curPage - 1) * PAGE_SIZE + 1}–{Math.min(curPage * PAGE_SIZE, filtered.length)}</span>
        </nav>
      )}
    </>
  );
}
