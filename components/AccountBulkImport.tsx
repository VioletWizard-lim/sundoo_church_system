"use client";

import { useState } from "react";
import { bulkCreateAccounts, type BulkAccountResult } from "@/app/actions/accounts";
import { readCsvFile } from "@/lib/bulkImport";
import { ACCOUNT_FIELDS, accountTemplateCsv, parseAccounts, resultCsv, type AccountRow } from "@/lib/accountImport";
import { MAX_BULK_ACCOUNTS } from "@/lib/auth";
import type { Department } from "@/lib/types";

function download(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** 관리자 전용: CSV 로 교사/서기/교역자 계정을 한 번에 만들기 */
export default function AccountBulkImport({
  departments, onDone, onClose,
}: {
  departments: Department[];
  onDone: () => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<AccountRow[] | null>(null);
  const [results, setResults] = useState<BulkAccountResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setRows(null);
    setResults(null);
    if (!/\.(csv|txt)$/i.test(file.name)) return setError("CSV 파일만 올릴 수 있습니다.");
    if (file.size > 256 * 1024) return setError("파일이 너무 큽니다.");
    const parsed = parseAccounts(await readCsvFile(file), departments.map((d) => d.name));
    if (parsed.error) return setError(parsed.error);
    setRows(parsed.rows);
  }

  const valid = rows?.filter((r) => r.errors.length === 0) ?? [];

  async function submit() {
    if (valid.length === 0) return;
    if (!confirm(`계정 ${valid.length}개를 만들까요?`)) return;
    setBusy(true);
    setError(null);
    const res = await bulkCreateAccounts(
      valid.map(({ loginId, name, role, department }) => ({ loginId, name, role, department })),
    );
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setResults(res.results);
    setRows(null);
    onDone();
  }

  function close() {
    if (results?.some((r) => r.ok) &&
        !confirm("창을 닫으면 초기 비밀번호를 다시 볼 수 없습니다. 결과 파일을 내려받으셨나요?")) return;
    setResults(null);
    onClose();
  }

  const okCount = results?.filter((r) => r.ok).length ?? 0;

  return (
    <section className="card">
      <div className="card-head">
        <h2>계정 일괄 등록 <span className="muted">(관리자)</span></h2>
        <button type="button" className="close-x" onClick={close} aria-label="닫기" title="닫기">×</button>
      </div>

      {!results && (
        <ol className="steps">
          <li>
            <button type="button" className="secondary"
              onClick={() => download(accountTemplateCsv(), "계정_일괄등록_양식.csv")}>양식 파일(CSV) 내려받기</button>
          </li>
          <li>
            한 줄에 한 명씩 작성합니다. 모든 칸이 <span className="badge required">필수</span>입니다 (관리자 역할은 부서를 비워도 됨).
            <div className="scroll-x">
              <table className="field-guide">
                <thead><tr><th>항목</th><th>예시</th><th>참고</th></tr></thead>
                <tbody>
                  {ACCOUNT_FIELDS.map((f) => (
                    <tr key={f.key}>
                      <td><strong>{f.label}</strong> <span className="badge required">필수</span></td>
                      <td><code>{f.example}</code></td>
                      <td className="muted small">
                        {f.key === "department" ? `${f.note}: ${departments.map((d) => d.name).join(", ")}` : f.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              비밀번호는 적지 않습니다. 계정마다 <strong>무작위 초기 비밀번호</strong>를 만들어 등록 후 한 번만 보여줍니다.
              한 번에 최대 {MAX_BULK_ACCOUNTS}명까지 등록할 수 있습니다.
            </p>
          </li>
          <li>
            CSV로 저장해 올립니다.
            <div className="row-form">
              <input type="file" accept=".csv,.txt,text/csv" onChange={onFile} aria-label="CSV 파일 선택" />
            </div>
          </li>
        </ol>
      )}

      {error && <p className="error">{error}</p>}

      {rows && (
        <>
          <p>
            만들 계정 <strong>{valid.length}개</strong>
            {rows.length - valid.length > 0 && <> · <span className="error">오류 {rows.length - valid.length}줄 (등록 안 함)</span></>}
          </p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>줄</th><th>아이디</th><th>이름</th><th>역할</th><th>부서</th><th>메모</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} className={r.errors.length ? "import-error" : ""}>
                    <td className="num">{r.line}</td>
                    <td><code>{r.loginId}</code></td>
                    <td>{r.name}</td>
                    <td>{r.role}</td>
                    <td>{r.role === "관리자" ? "(전체)" : r.department}</td>
                    <td className="small">{r.errors.join(" / ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions" style={{ marginTop: "1rem" }}>
            <button onClick={submit} disabled={busy || valid.length === 0}>
              {busy ? "만드는 중... (창을 닫지 마세요)" : `계정 ${valid.length}개 만들기`}
            </button>
          </div>
        </>
      )}

      {results && (
        <>
          <p className="notice">
            🔒 <strong>초기 비밀번호는 지금 한 번만 볼 수 있습니다.</strong> 결과 파일을 내려받아 본인에게 직접 전달하고,
            전달이 끝나면 파일을 삭제해 주세요. 첫 로그인 후 설정 → 계정 관리 → 내 계정에서 비밀번호를 바꾸도록 안내해 주세요.
          </p>
          <p>
            성공 <strong>{okCount}개</strong>
            {results.length - okCount > 0 && <> · <span className="error">실패 {results.length - okCount}개</span></>}
          </p>
          <div className="actions">
            <button onClick={() => download(resultCsv(results), "계정_등록결과_초기비밀번호.csv")}>결과 내려받기 (CSV)</button>
          </div>
          <div className="table-wrap" style={{ marginTop: ".75rem" }}>
            <table>
              <thead><tr><th>아이디</th><th>이름</th><th>초기 비밀번호</th><th>결과</th></tr></thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} className={r.ok ? "" : "import-error"}>
                    <td><code>{r.loginId}</code></td>
                    <td>{r.name}</td>
                    <td>{r.password ? <code>{r.password}</code> : ""}</td>
                    <td className="small">{r.ok ? "성공" : `실패: ${r.error}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
