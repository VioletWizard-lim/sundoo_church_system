"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { StudentNote } from "@/lib/types";

/**
 * 학생 메모와 최근 결석 사유 (담임이 쓰고, 담임·교역자만 봄)
 * canWrite: 이 학생 반의 담임이면 true. 교역자는 읽기만.
 * 실제 권한은 DB 규칙이 다시 확인한다.
 */
export default function StudentNotes({ studentId, studentName, myUserId, canWrite, onClose }: {
  studentId: number;
  studentName: string;
  myUserId: string;
  canWrite: boolean;
  onClose: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [notes, setNotes] = useState<StudentNote[]>([]);
  const [reasons, setReasons] = useState<{ date: string; reason: string }[]>([]);
  const [authors, setAuthors] = useState<Map<string, string>>(new Map());
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [n, r] = await Promise.all([
      supabase.from("student_notes").select("*").eq("student_id", studentId).order("created_at", { ascending: false }),
      supabase.from("absence_reasons").select("reason, services(date)").eq("student_id", studentId)
        .order("updated_at", { ascending: false }).limit(20),
    ]);
    const err = n.error ?? r.error;
    if (err) setError(err.message);
    const list = (n.data ?? []) as StudentNote[];
    setNotes(list);
    type R = { reason: string; services: { date: string } | { date: string }[] | null };
    setReasons(((r.data ?? []) as R[])
      .map((x) => ({ reason: x.reason, date: (Array.isArray(x.services) ? x.services[0]?.date : x.services?.date) ?? "" }))
      .sort((a, b) => b.date.localeCompare(a.date)));
    // 작성자 이름 (볼 수 있는 계정만. 안 보이면 '담임')
    const ids = [...new Set(list.map((x) => x.written_by))];
    if (ids.length) {
      const { data } = await supabase.from("staff").select("user_id, name").in("user_id", ids);
      setAuthors(new Map((data ?? []).map((s) => [s.user_id as string, s.name as string])));
    }
  }, [supabase, studentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    const { error } = await p;
    setBusy(false);
    setError(error ? error.message : null);
    if (!error) load();
    return !error;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const note = text.trim();
    if (!note) return;
    if (await run(supabase.from("student_notes").insert({ student_id: studentId, note, written_by: myUserId }))) setText("");
  }

  async function saveEdit() {
    if (!editing || !editing.text.trim()) return;
    if (await run(supabase.from("student_notes").update({ note: editing.text.trim() }).eq("id", editing.id))) setEditing(null);
  }

  function remove(n: StudentNote) {
    if (!confirm("이 메모를 삭제할까요?")) return;
    run(supabase.from("student_notes").delete().eq("id", n.id));
  }

  const when = (iso: string) => iso.slice(0, 10);

  return (
    <section className="card">
      <div className="card-head">
        <h2>{studentName} 메모 <span className="muted small">담임·교역자만 볼 수 있습니다</span></h2>
        <button type="button" className="close-x" onClick={onClose} aria-label="닫기" title="닫기">×</button>
      </div>

      {canWrite && (
        <form onSubmit={add} className="note-form">
          <textarea value={text} maxLength={1000} rows={3} placeholder="예: 가족 이사 준비로 당분간 결석 예정"
            onChange={(e) => setText(e.target.value)} />
          <button type="submit" disabled={busy || !text.trim()}>메모 추가</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}

      {notes.length === 0 ? <p className="muted">메모가 없습니다.</p> : (
        <ul className="note-list">
          {notes.map((n) => (
            <li key={n.id}>
              <div className="muted small">
                {when(n.created_at)} · {authors.get(n.written_by) ?? "담임"}
                {n.updated_at.slice(0, 16) !== n.created_at.slice(0, 16) && " (수정됨)"}
              </div>
              {editing?.id === n.id ? (
                <>
                  <textarea value={editing.text} maxLength={1000} rows={3}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                  <div className="actions">
                    <button onClick={saveEdit} disabled={busy}>저장</button>
                    <button className="secondary" onClick={() => setEditing(null)}>취소</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="note-text">{n.note}</p>
                  {canWrite && n.written_by === myUserId && (
                    <div className="actions">
                      <button className="secondary" onClick={() => setEditing({ id: n.id, text: n.note })}>수정</button>
                      <button className="danger" onClick={() => remove(n)}>삭제</button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3>최근 결석 사유</h3>
      {reasons.length === 0 ? <p className="muted small">기록된 결석 사유가 없습니다. (출석 체크 화면에서 결석한 학생 옆에 적습니다)</p> : (
        <table>
          <tbody>
            {reasons.map((r, i) => (
              <tr key={i}><td>{r.date}</td><td className="wrap">{r.reason}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
