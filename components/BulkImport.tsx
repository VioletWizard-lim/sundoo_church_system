"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  FIELD_LABEL, FIELD_SPECS, MAX_ROWS, REQUIRED_FIELDS, parseStudents, readCsvFile, templateCsv,
  type ParseResult, type ParsedRow,
} from "@/lib/bulkImport";
import { toYmd } from "@/lib/date";
import type { ClassRow, Department, StudentSummary } from "@/lib/types";

// ok: 등록, warn: 등록(확인 필요), check: 동명이인 확인 필요(기본 제외, 체크하면 등록),
// dup: 이미 있는 학생(기본 제외, 체크하면 등록), error: 등록 불가
type Status = "ok" | "warn" | "check" | "dup" | "error";
interface Checked { row: ParsedRow; status: Status; notes: string[]; classId: number | null }

const MAX_FILE_BYTES = 1024 * 1024; // 1MB

export default function BulkImport({
  department, classes, existing, onDone, onClose,
}: {
  department: Department;
  classes: ClassRow[];
  existing: StudentSummary[];
  onDone: (count: number) => void;
  onClose: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 줄별 등록 여부를 직접 바꾼 값 (없으면 상태에 따른 기본값)
  const [include, setInclude] = useState<Record<number, boolean>>({});

  function downloadTemplate() {
    const blob = new Blob([templateCsv()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `학생_일괄등록_양식_${department.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setParsed(null);
    if (!/\.(csv|txt)$/i.test(file.name)) return setError("CSV 파일만 올릴 수 있습니다. 엑셀에서 'CSV'로 저장해 주세요.");
    if (file.size > MAX_FILE_BYTES) return setError("파일이 너무 큽니다 (1MB 이하).");
    setFileName(file.name);
    const result = parseStudents(await readCsvFile(file));
    if (result.rows.length === 0) return setError("파일에 학생 정보가 없습니다.");
    const missing = REQUIRED_FIELDS.filter((f) => !result.columns.includes(f));
    if (missing.length) {
      return setError(`필수 항목 칸(${missing.map((f) => FIELD_LABEL[f]).join(", ")})을 찾지 못했습니다. 양식 파일을 사용해 주세요.`);
    }
    setInclude({});
    setParsed(result);
  }

  // 검사: 반 이름 확인, 이미 등록된 학생 / 동명이인 / 파일 안 중복 확인
  //  - 이름과 생년월일이 모두 같으면 같은 학생 (건너뜀)
  //  - 이름만 같고 생년월일이 다르면 동명이인 (등록)
  //  - 이름만 같고 생년월일을 비교할 수 없으면 판단 불가 → 확인 후 체크해야 등록
  const checked: Checked[] = useMemo(() => {
    if (!parsed) return [];
    const key = (name: string, birth: string) => `${name}|${birth}`;
    const existingKeys = new Set(existing.filter((s) => s.birth_date).map((s) => key(s.name, s.birth_date!)));
    const existingByName = new Map<string, StudentSummary[]>();
    for (const s of existing) existingByName.set(s.name, [...(existingByName.get(s.name) ?? []), s]);
    const seen = new Set<string>();
    const seenNames = new Set<string>();
    return parsed.rows.map((row) => {
      const notes = [...row.errors, ...row.warnings];
      if (row.errors.length) return { row, status: "error", notes, classId: null };

      let classId: number | null = null;
      if (row.class_name) {
        const c = classes.find((x) => x.name.replace(/\s/g, "") === row.class_name!.replace(/\s/g, ""));
        if (c) classId = c.id;
        else notes.push(`'${row.class_name}' 반이 없어 반 미배정으로 등록`);
      }

      if (row.birth_date) {
        const k = key(row.name, row.birth_date);
        if (existingKeys.has(k)) return { row, status: "dup", notes: ["이미 등록된 학생 (이름·생년월일 같음)"], classId };
        if (seen.has(k)) return { row, status: "dup", notes: ["파일 안에서 중복 (이름·생년월일 같음)"], classId };
        seen.add(k);
      }

      const sameName = existingByName.get(row.name) ?? [];
      const comparable = row.birth_date && sameName.every((s) => s.birth_date);
      if (sameName.length > 0) {
        const who = sameName.map((s) => `${s.class_name ?? "반 미배정"}${s.birth_date ? `, ${s.birth_date}` : ""}`).join(" / ");
        if (comparable) {
          notes.push(`동명이인 (기존: ${who})`);
        } else {
          seenNames.add(row.name);
          return { row, status: "check", classId,
            notes: [...notes, `같은 이름 학생이 이미 있음 (기존: ${who}). 생년월일로 구분할 수 없어 동명이인이면 체크하세요`] };
        }
      }
      if (seenNames.has(row.name)) notes.push("파일 안에 같은 이름이 또 있음 (동명이인이 아니면 체크 해제)");
      seenNames.add(row.name);
      return { row, status: notes.length ? "warn" : "ok", notes, classId };
    });
  }, [parsed, existing, classes]);

  const isIncluded = (c: Checked) =>
    c.status !== "error" && (include[c.row.line] ?? (c.status === "ok" || c.status === "warn"));
  const toInsert = checked.filter(isIncluded);
  const count = (s: Status) => checked.filter((c) => c.status === s).length;

  async function submit() {
    if (toInsert.length === 0) return;
    if (!confirm(`${department.name}에 학생 ${toInsert.length}명을 등록할까요?`)) return;
    setBusy(true);
    setError(null);
    const today = toYmd(new Date());
    const payload = toInsert.map(({ row, classId }) => ({
      department_id: department.id,
      class_id: classId,
      member_type: "member" as const,
      name: row.name,
      gender: row.gender,
      birth_date: row.birth_date,
      school: row.school,
      phone: row.phone,
      parent_phone: row.parent_phone,
      address: row.address,
      registered_at: today,
      long_absent_since: row.long_absent ? today : null,
    }));
    // 한 번에 모두 저장 (중간에 실패하면 아무것도 저장되지 않음)
    const { error } = await supabase.from("students").insert(payload);
    setBusy(false);
    if (error) return setError(`등록하지 못했습니다: ${error.message}`);
    onDone(payload.length);
  }

  const label: Record<Status, string> = {
    ok: "정상", warn: "확인", check: "동명이인?", dup: "이미 있음", error: "오류",
  };

  return (
    <section className="card">
      <div className="card-head">
        <h2>{department.name} 학생 일괄 등록</h2>
        <button type="button" className="close-x" onClick={onClose} aria-label="닫기" title="닫기">×</button>
      </div>
      <ol className="steps">
        <li>
          <button type="button" className="secondary" onClick={downloadTemplate}>양식 파일(CSV) 내려받기</button>
        </li>
        <li>
          엑셀이나 구글 시트로 열어 한 줄에 학생 한 명씩 작성합니다. 머리글(첫 줄)은 지우지 마세요.
          <div className="scroll-x">
          <table className="field-guide">
            <thead><tr><th>항목</th><th>입력</th><th>예시</th><th>참고</th></tr></thead>
            <tbody>
              {FIELD_SPECS.map((f) => (
                <tr key={f.field}>
                  <td><strong>{f.label}</strong></td>
                  <td>{f.required ? <span className="badge required">필수</span> : <span className="badge">선택</span>}</td>
                  <td><code>{f.example}</code></td>
                  <td className="muted small">
                    {f.field === "class_name"
                      ? `이 부서의 반 이름: ${classes.map((c) => c.name).join(", ") || "아직 없음"} (비우면 반 미배정)`
                      : (f.note ?? "")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <p className="muted small">
            <span className="badge required">필수</span> 항목이 비어 있는 줄은 등록되지 않습니다.
            선택 항목은 비워도 됩니다. 한 번에 최대 {MAX_ROWS}명까지 등록할 수 있습니다.
          </p>
        </li>
        <li>
          <strong>CSV</strong> 형식으로 저장한 뒤 올립니다. (구글 시트: 파일 → 다운로드 → CSV)
          <div className="row-form">
            <input type="file" accept=".csv,.txt,text/csv" onChange={onFile} aria-label="CSV 파일 선택" />
          </div>
        </li>
      </ol>

      {error && <p className="error">{error}</p>}

      {parsed && (
        <>
          <h3>{fileName} 확인</h3>
          <p>
            등록 <strong>{toInsert.length}명</strong>
            {count("warn") > 0 && <> · 확인 {count("warn")}</>}
            {count("check") > 0 && <> · <strong>동명이인 확인 필요 {count("check")}</strong></>}
            {count("dup") > 0 && <> · 이미 있음 {count("dup")}</>}
            {count("error") > 0 && <> · <span className="error">오류 {count("error")}</span></>}
            {parsed.tooMany && <span className="error"> · {MAX_ROWS}명을 넘는 줄은 제외됨</span>}
          </p>
          <p className="muted small">
            체크된 줄만 등록됩니다. <strong>동명이인?</strong> 줄은 기존 학생과 같은 사람인지 알 수 없어 기본으로 빠져 있으니,
            다른 학생(동명이인)이면 체크해 주세요. 구분을 위해 생년월일을 함께 적는 것을 권장합니다.
          </p>
          {!parsed.hasHeader && (
            <p className="notice small">머리글이 없어 칸 순서를 {Object.values(FIELD_LABEL).slice(0, 7).join(", ")} 순으로 읽었습니다.</p>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>등록</th><th>줄</th><th>상태</th><th>이름</th><th>성별</th><th>생년월일</th><th>학교</th>
                  <th>연락처</th><th>부모 연락처</th><th>주소</th><th>반</th><th>장기결석</th><th>메모</th></tr>
              </thead>
              <tbody>
                {checked.map((c) => {
                  const { row, status, notes, classId } = c;
                  return (
                  <tr key={row.line} className={`import-${status}`}>
                    <td>
                      <input type="checkbox" checked={isIncluded(c)} disabled={status === "error"}
                        aria-label={`${row.line}번째 줄 등록`}
                        onChange={(e) => setInclude((m) => ({ ...m, [row.line]: e.target.checked }))} />
                    </td>
                    <td className="num">{row.line}</td>
                    <td>{label[status]}</td>
                    <td>{row.name}</td>
                    <td>{row.gender ?? ""}</td>
                    <td>{row.birth_date ?? ""}</td>
                    <td>{row.school ?? ""}</td>
                    <td>{row.phone ?? ""}</td>
                    <td>{row.parent_phone ?? ""}</td>
                    <td>{row.address ?? ""}</td>
                    <td>{classId ? classes.find((c) => c.id === classId)?.name : "미배정"}</td>
                    <td>{row.long_absent ? "O" : ""}</td>
                    <td className="small">{notes.join(" / ")}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="actions" style={{ marginTop: "1rem" }}>
        <button onClick={submit} disabled={busy || toInsert.length === 0}>
          {busy ? "등록 중..." : `${toInsert.length}명 등록`}
        </button>
        <button className="secondary" onClick={onClose}>닫기</button>
      </div>
    </section>
  );
}
