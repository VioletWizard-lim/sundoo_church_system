/**
 * 학생 일괄 등록: 구글 시트/엑셀에서 복사한 표(탭 구분) 또는 CSV 를 읽어 학생 목록으로 바꾼다.
 * 외부 서비스로 보내지 않고 브라우저 안에서만 처리한다.
 */

export const MAX_ROWS = 500;

export type Field =
  | "name" | "gender" | "birth_date" | "school" | "phone" | "parent_phone" | "address" | "class_name" | "long_absent";

/** 머리글 이름 -> 필드 (공백 제거 후 비교) */
const HEADER_ALIASES: Record<string, Field> = {
  이름: "name", 성명: "name", 학생: "name", 학생이름: "name",
  성별: "gender",
  생년월일: "birth_date", 생일: "birth_date",
  학교: "school",
  연락처: "phone", 전화: "phone", 전화번호: "phone", 휴대폰: "phone", 학생연락처: "phone",
  부모연락처: "parent_phone", 부모님연락처: "parent_phone", 보호자연락처: "parent_phone", 학부모연락처: "parent_phone",
  주소: "address",
  반: "class_name", 소속반: "class_name",
  장기결석: "long_absent", 장기결석자: "long_absent", 장결: "long_absent", 장결자: "long_absent",
};

/** 양식의 각 항목: 필수 여부와 입력 예시 (화면 안내와 양식 파일이 함께 사용) */
export interface FieldSpec { field: Field; label: string; required: boolean; example: string; note?: string }

export const FIELD_SPECS: FieldSpec[] = [
  { field: "name", label: "이름", required: true, example: "홍길동" },
  { field: "gender", label: "성별", required: false, example: "남", note: "남/여 (남자/여자도 가능)" },
  { field: "birth_date", label: "생년월일", required: false, example: "2015-03-02", note: "2015.3.2, 20150302 도 가능" },
  { field: "school", label: "학교", required: false, example: "선두초" },
  { field: "phone", label: "연락처", required: false, example: "010-1234-5678" },
  { field: "parent_phone", label: "부모 연락처", required: false, example: "010-9876-5432" },
  { field: "address", label: "주소", required: false, example: "OO시 OO구 OO로 12" },
  { field: "class_name", label: "반", required: false, example: "1반", note: "비우면 반 미배정" },
  { field: "long_absent", label: "장기결석", required: false, example: "O", note: "장기 결석자면 O, 아니면 비워 두세요" },
];

export const REQUIRED_FIELDS = FIELD_SPECS.filter((f) => f.required).map((f) => f.field);

/** 머리글이 없을 때 기본 칸 순서 (시트의 학생 명부 순서) */
export const DEFAULT_ORDER: Field[] = ["name", "gender", "birth_date", "school", "phone", "parent_phone", "address"];

export const FIELD_LABEL: Record<Field, string> = {
  name: "이름", gender: "성별", birth_date: "생년월일", school: "학교",
  phone: "연락처", parent_phone: "부모 연락처", address: "주소", class_name: "반", long_absent: "장기결석",
};

export interface ParsedRow {
  line: number; // 원본 줄 번호 (1부터)
  name: string;
  gender: "남" | "여" | null;
  birth_date: string | null;
  school: string | null;
  phone: string | null;
  parent_phone: string | null;
  address: string | null;
  class_name: string | null;
  long_absent: boolean;
  errors: string[]; // 있으면 등록하지 않음
  warnings: string[]; // 등록은 하되 확인 필요
}

export interface ParseResult {
  rows: ParsedRow[];
  columns: (Field | null)[]; // 각 칸이 무엇으로 인식됐는지 (null = 무시)
  hasHeader: boolean;
  tooMany: boolean;
}

/** 탭(시트 복사) 또는 쉼표(CSV)로 나눈 표. 따옴표 안의 줄바꿈/구분자 처리 */
export function splitTable(text: string): string[][] {
  const clean = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const firstLine = clean.split("\n", 1)[0];
  const sep = firstLine.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

function headerField(cell: string): Field | null {
  // '이름(필수)', '*이름' 같은 표시는 떼고 비교
  const key = cell.replace(/\(.*?\)|\*/g, "").replace(/\s/g, "");
  return HEADER_ALIASES[key] ?? null;
}

/** 여러 날짜 표기를 'YYYY-MM-DD' 로. 실패하면 null */
export function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?\.?$/);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = s.match(/^(\d{4})(\d{2})(\d{2})$/))) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = s.match(/^(\d{2})(\d{2})(\d{2})$/))) {
    // 6자리(YYMMDD): 학생이므로 2000년대로 보고, 미래면 1900년대
    const yy = Number(match[1]);
    const thisYY = new Date().getFullYear() % 100;
    y = yy <= thisYY ? 2000 + yy : 1900 + yy;
    [m, d] = [Number(match[2]), Number(match[3])];
  } else return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  if (y < 1900 || date > new Date()) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 장기결석 칸: O/예/Y 등은 true, 비었거나 X/아니오는 false, 그 밖은 undefined */
export function normalizeYes(raw: string): boolean | undefined {
  const s = raw.trim().toLowerCase();
  if (!s || ["x", "n", "no", "아니오", "아님", "-", "0"].includes(s)) return false;
  if (["o", "○", "◯", "●", "v", "✓", "✔", "y", "yes", "예", "네", "1", "장결", "장기결석", "true"].includes(s)) return true;
  return undefined;
}

export function normalizeGender(raw: string): "남" | "여" | null | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (["남", "남자", "m", "male", "남성"].includes(s)) return "남";
  if (["여", "여자", "f", "female", "여성"].includes(s)) return "여";
  return undefined; // 알 수 없음
}

/** 전화번호: 숫자만 남겨 010-1234-5678 형태로. 모양이 다르면 입력 그대로 */
export function normalizePhone(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const digits = s.replace(/\D/g, "");
  if (/^01\d{8,9}$/.test(digits)) {
    return digits.length === 11
      ? `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
      : `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (/^1\d{9}$/.test(digits)) return normalizePhone("0" + digits); // 시트에서 앞 0 이 빠진 경우
  return s.slice(0, 30);
}

const limit = (s: string, n: number) => (s.trim() ? s.trim().slice(0, n) : null);

export function parseStudents(text: string): ParseResult {
  const table = splitTable(text);
  if (table.length === 0) return { rows: [], columns: [], hasHeader: false, tooMany: false };

  const headerGuess = table[0].map(headerField);
  const hasHeader = headerGuess.includes("name");
  const columns: (Field | null)[] = hasHeader
    ? headerGuess
    : table[0].map((_, i) => DEFAULT_ORDER[i] ?? null);
  const body = hasHeader ? table.slice(1) : table;
  const offset = hasHeader ? 2 : 1;

  const rows = body.slice(0, MAX_ROWS).map((cells, i): ParsedRow => {
    const get = (f: Field) => {
      const idx = columns.indexOf(f);
      return idx >= 0 ? (cells[idx] ?? "") : "";
    };
    const errors: string[] = [];
    const warnings: string[] = [];

    const name = get("name").trim().slice(0, 50);
    for (const spec of FIELD_SPECS) {
      if (spec.required && !get(spec.field).trim()) errors.push(`${spec.label}(필수) 없음`);
    }

    const g = normalizeGender(get("gender"));
    if (g === undefined) warnings.push(`성별 '${get("gender")}'을(를) 알 수 없어 비워 둠`);

    const longAbsent = normalizeYes(get("long_absent"));
    if (longAbsent === undefined) warnings.push(`장기결석 '${get("long_absent")}'을(를) 알 수 없어 장기 결석 아님으로 등록`);

    const rawBirth = get("birth_date");
    const birth = normalizeDate(rawBirth);
    if (rawBirth.trim() && !birth) warnings.push(`생년월일 '${rawBirth}'을(를) 읽을 수 없어 비워 둠`);

    return {
      line: i + offset,
      name,
      gender: g ?? null,
      birth_date: birth,
      school: limit(get("school"), 50),
      phone: normalizePhone(get("phone")),
      parent_phone: normalizePhone(get("parent_phone")),
      address: limit(get("address"), 200),
      class_name: limit(get("class_name"), 50),
      long_absent: longAbsent ?? false,
      errors,
      warnings,
    };
  });

  return { rows, columns, hasHeader, tooMany: body.length > MAX_ROWS };
}

/** 양식 파일 머리글 */
export const TEMPLATE_HEADERS = FIELD_SPECS.map((f) => (f.required ? `${f.label}(필수)` : f.label));

/** 엑셀에서 한글이 깨지지 않도록 BOM 을 붙인 CSV 양식 */
export function templateCsv(): string {
  return "﻿" + TEMPLATE_HEADERS.join(",") + "\r\n";
}

/** 업로드 파일을 글자로 읽기: UTF-8 이 아니면 한국어 엑셀 기본값(EUC-KR/CP949)으로 */
export async function readCsvFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}
