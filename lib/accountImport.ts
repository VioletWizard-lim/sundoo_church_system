/**
 * 계정 일괄 등록용 CSV 양식 읽기. (학생 일괄 등록과 같은 CSV 읽기 기능 사용)
 * 비밀번호는 파일에 적지 않고, 서버가 무작위로 만들어 결과로 한 번만 보여준다.
 */
import { splitTable } from "@/lib/bulkImport";
import { LOGIN_ID_PATTERN, LOGIN_ID_RULE, MAX_BULK_ACCOUNTS } from "@/lib/auth";

export const ROLE_LABELS = ["교사", "서기", "교역자", "관리자"] as const;

export const ACCOUNT_FIELDS = [
  { key: "loginId", label: "아이디", example: "kim01", note: LOGIN_ID_RULE },
  { key: "name", label: "이름", example: "김선생", note: "1~30자" },
  { key: "role", label: "역할", example: "교사", note: "교사 / 서기 / 교역자 / 관리자" },
  { key: "department", label: "부서", example: "초등1부", note: "부서 관리에 있는 이름 그대로 (관리자는 비워도 됨)" },
] as const;

type Key = (typeof ACCOUNT_FIELDS)[number]["key"];

export interface AccountRow {
  line: number;
  loginId: string;
  name: string;
  role: string;
  department: string;
  errors: string[];
}

export function accountTemplateCsv(): string {
  return "﻿" + ACCOUNT_FIELDS.map((f) => `${f.label}(필수)`).join(",") + "\r\n";
}

export function parseAccounts(
  text: string,
  departmentNames: string[],
): { rows: AccountRow[]; error?: string } {
  const table = splitTable(text);
  if (table.length < 2) return { rows: [], error: "파일에 계정 정보가 없습니다." };

  const norm = (s: string) => s.replace(/\(.*?\)|\*|\s/g, "");
  const header = table[0].map(norm);
  const idx: Record<Key, number> = {
    loginId: header.indexOf("아이디"),
    name: header.indexOf("이름"),
    role: header.indexOf("역할"),
    department: header.indexOf("부서"),
  };
  const missing = ACCOUNT_FIELDS.filter((f) => idx[f.key] < 0).map((f) => f.label);
  if (missing.length) return { rows: [], error: `머리글에서 ${missing.join(", ")} 칸을 찾지 못했습니다. 양식 파일을 사용해 주세요.` };

  const body = table.slice(1);
  if (body.length > MAX_BULK_ACCOUNTS) {
    return { rows: [], error: `한 번에 ${MAX_BULK_ACCOUNTS}명까지 등록할 수 있습니다. 파일을 나눠 주세요.` };
  }

  const depts = new Set(departmentNames.map(norm));
  const seen = new Map<string, number>();
  const rows = body.map((cells, i): AccountRow => {
    const get = (k: Key) => (cells[idx[k]] ?? "").trim();
    const loginId = get("loginId").toLowerCase();
    const name = get("name");
    const role = get("role");
    const department = get("department");
    const errors: string[] = [];

    if (!LOGIN_ID_PATTERN.test(loginId)) errors.push(loginId ? "아이디 형식이 맞지 않음" : "아이디 없음");
    if (!name) errors.push("이름 없음");
    else if (name.length > 30) errors.push("이름이 너무 김");
    if (!(ROLE_LABELS as readonly string[]).includes(role)) errors.push(role ? `역할 '${role}'을(를) 알 수 없음` : "역할 없음");
    if (role !== "관리자") {
      if (!department) errors.push("부서 없음");
      else if (!depts.has(norm(department))) errors.push(`'${department}' 부서가 없음`);
    }
    if (loginId && seen.has(loginId)) errors.push(`${seen.get(loginId)}번째 줄과 아이디 중복`);
    if (loginId && !seen.has(loginId)) seen.set(loginId, i + 2);

    return { line: i + 2, loginId, name, role, department, errors };
  });
  return { rows };
}

/** 결과(아이디·이름·초기 비밀번호) CSV */
export function resultCsv(rows: { loginId: string; name: string; password?: string; error?: string }[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [["아이디", "이름", "초기 비밀번호", "결과"].join(",")];
  for (const r of rows) {
    lines.push([r.loginId, r.name, r.password ?? "", r.error ? `실패: ${r.error}` : "성공"].map(esc).join(","));
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}
