"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useDepartments } from "@/lib/useDepartments";
import { useMe } from "@/lib/useMe";
import DepartmentSelect from "@/components/DepartmentSelect";
import BulkImport from "@/components/BulkImport";
import { toYmd } from "@/lib/date";
import type { ClassRow, Department, Student, StudentSummary } from "@/lib/types";

export default function StudentsPage() {
  const { departments, selected, setSelectedId, loading } = useDepartments();
  const { canManage, loading: meLoading } = useMe();

  return (
    <>
      <div className="toolbar">
        <h1>학생 명부</h1>
        <DepartmentSelect departments={departments} selected={selected} onChange={setSelectedId} />
      </div>
      {loading || meLoading ? <p>불러오는 중...</p> : selected && (
        <StudentList key={selected.id} department={selected} canManage={canManage(selected.id)} />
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

function StudentList({ department, canManage }: { department: Department; canManage: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<StudentSummary[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ id: number | null; form: FormState } | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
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
    const payload = {
      ...f,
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

  const filtered = rows.filter((r) => (showInactive || r.is_active) && r.name.includes(search.trim()));
  const classOrder = (r: StudentSummary) =>
    r.member_type === "visitor" ? 1e9 : classes.findIndex((c) => c.id === r.class_id) + (r.class_id ? 0 : 1e8);
  filtered.sort((a, b) => classOrder(a) - classOrder(b) || a.name.localeCompare(b.name));

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setEditing((ed) => ed && { ...ed, form: { ...ed.form, [k]: v } });
  const text = (v: string) => (v.trim() === "" ? null : v);

  return (
    <>
      <div className="toolbar">
        <input placeholder="이름 검색" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="inline">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          재적 아닌 학생도 보기
        </label>
        {canManage && <button onClick={() => { setImporting(false); setEditing({ id: null, form: { ...EMPTY_FORM } }); }}>학생 추가</button>}
        {canManage && <button className="secondary" onClick={() => { setEditing(null); setNotice(null); setImporting(true); }}>일괄 등록</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}

      {importing && canManage && (
        <BulkImport department={department} classes={classes} existing={rows}
          onClose={() => setImporting(false)}
          onDone={(n) => { setImporting(false); setNotice(`학생 ${n}명을 등록했습니다.`); load(); }} />
      )}

      {editing && (
        <form onSubmit={save} className="card grid-form">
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

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>반</th><th>이름</th><th>성별</th><th>생년월일</th><th>학교</th>
              <th>연락처</th><th>부모 연락처</th><th>주소</th>
              {department.uses_talent && <th>총 달란트</th>}
              <th>출석률</th><th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} className={r.is_active ? "" : "inactive"}>
                <td>{r.member_type === "visitor" ? "새친구" : (r.class_name ?? "-")}</td>
                <td>
                  {r.name}
                  {(nameCount.get(r.name) ?? 0) > 1 && <span className="badge" title="같은 이름의 학생이 있습니다">동명이인</span>}
                </td>
                <td>{r.gender ?? ""}</td>
                <td>{r.birth_date ?? ""}</td>
                <td>{r.school ?? ""}</td>
                <td>{r.phone ?? ""}</td>
                <td>{r.parent_phone ?? ""}</td>
                <td>{r.address ?? ""}</td>
                {department.uses_talent && <td className="num">{r.total_talents ?? 0}</td>}
                <td className="num">{r.attendance_rate != null ? `${r.attendance_rate}%` : "-"}</td>
                <td className="actions">
                  {department.uses_talent && <button className="secondary" onClick={() => adjustTalent(r)}>달란트 ±</button>}
                  {canManage && (
                    <button className="secondary" onClick={() => setEditing({ id: r.id, form: toForm(r) })}>수정</button>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={11} className="muted">학생이 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
