"use server";

import { randomInt } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_BULK_ACCOUNTS, LOGIN_ID_PATTERN, LOGIN_ID_RULE, loginIdToEmail, validatePassword } from "@/lib/auth";
import type { StaffRole } from "@/lib/types";

/**
 * 계정 관리 서버 액션.
 * 브라우저에서 넘어온 값은 전부 믿지 않고, 매번 서버에서
 * "로그인한 사람이 누구인지 / 이 작업을 해도 되는지"를 DB 에서 다시 확인한다.
 */

type Result = { ok: true } | { ok: false; error: string };

interface Caller {
  userId: string;
  isAdmin: boolean;
  roles: Map<number, StaffRole>; // 부서별 내 역할
}

function isStaffRole(v: unknown): v is StaffRole {
  return v === "pastor" || v === "secretary" || v === "teacher";
}

async function getCaller(): Promise<Caller | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser(); // 서버에서 토큰을 검증
  if (!user) return null;

  const admin = createAdminClient();
  const [{ data: staff }, { data: memberships }] = await Promise.all([
    admin.from("staff").select("is_admin").eq("user_id", user.id).maybeSingle(),
    admin.from("department_staff").select("department_id, role").eq("user_id", user.id),
  ]);
  if (!staff) return null;
  return {
    userId: user.id,
    isAdmin: staff.is_admin,
    roles: new Map((memberships ?? []).map((m) => [m.department_id, m.role as StaffRole])),
  };
}

const DENIED: Result = { ok: false, error: "권한이 없습니다." };

type NewAccount = {
  loginId: string;
  name: string;
  password: string;
  departmentId: number | null;
  role: StaffRole | "admin";
};

/** 입력값 검사. 문제가 있으면 오류 문구, 없으면 정리된 값 */
function validateNewAccount(input: NewAccount): { error: string } | { value: NewAccount } {
  const loginId = String(input.loginId ?? "").trim().toLowerCase();
  const name = String(input.name ?? "").trim();
  const password = String(input.password ?? "");
  const role = input.role;
  const departmentId = input.departmentId == null ? null : Number(input.departmentId);

  if (!LOGIN_ID_PATTERN.test(loginId)) return { error: `아이디 형식: ${LOGIN_ID_RULE}` };
  if (!name || name.length > 30) return { error: "이름을 1~30자로 입력해 주세요." };
  const pwError = validatePassword(password);
  if (pwError) return { error: pwError };
  if (role !== "admin" && !isStaffRole(role)) return { error: "역할이 올바르지 않습니다." };
  if (role !== "admin" && (departmentId == null || !Number.isInteger(departmentId))) {
    return { error: "부서를 선택해 주세요." };
  }
  return { value: { loginId, name, password, role, departmentId } };
}

/** 계정 만들기 (호출자 권한 확인과 입력 검사를 마친 뒤에만 부른다) */
async function insertAccount(a: NewAccount): Promise<Result> {
  const admin = createAdminClient();
  const { data: exists } = await admin.from("staff").select("user_id").eq("login_id", a.loginId).maybeSingle();
  if (exists) return { ok: false, error: "이미 사용 중인 아이디입니다." };

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: loginIdToEmail(a.loginId),
    password: a.password,
    email_confirm: true,
  });
  if (createError || !created.user) {
    console.error("createUser failed", createError);
    return { ok: false, error: "계정을 만들지 못했습니다. 아이디가 이미 있는지 확인해 주세요." };
  }
  const userId = created.user.id;

  const { error: staffError } = await admin
    .from("staff")
    .insert({ user_id: userId, login_id: a.loginId, name: a.name, is_admin: a.role === "admin" });
  let linkError = null;
  if (!staffError && a.role !== "admin") {
    ({ error: linkError } = await admin
      .from("department_staff")
      .insert({ department_id: a.departmentId, user_id: userId, role: a.role }));
  }
  if (staffError || linkError) {
    console.error("staff insert failed", staffError ?? linkError);
    await admin.auth.admin.deleteUser(userId); // 반쯤 만들어진 계정 정리
    return { ok: false, error: "계정 정보를 저장하지 못했습니다." };
  }
  return { ok: true };
}

export async function createAccount(input: NewAccount): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;
  // 권한: 계정 생성(부여)은 관리자만
  if (!caller.isAdmin) return DENIED;
  const checked = validateNewAccount(input);
  if ("error" in checked) return { ok: false, error: checked.error };
  return insertAccount(checked.value);
}

/* ---------------- 계정 일괄 등록 (관리자) ---------------- */


/** 헷갈리는 글자(0/O, 1/l/I)를 뺀 무작위 초기 비밀번호 (영문+숫자 12자) */
function generatePassword(): string {
  const letters = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const all = letters + digits;
  const pick = (set: string) => set[randomInt(set.length)];
  const chars = [pick(letters), pick(digits), ...Array.from({ length: 10 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const ROLE_BY_LABEL: Record<string, StaffRole | "admin"> = {
  관리자: "admin", 교역자: "pastor", 서기: "secretary", 교사: "teacher",
};

export type BulkAccountResult = {
  loginId: string;
  name: string;
  ok: boolean;
  error?: string;
  password?: string; // 성공한 계정의 초기 비밀번호 (이 응답에서 한 번만 전달)
};

export async function bulkCreateAccounts(
  rows: { loginId: string; name: string; role: string; department: string }[],
): Promise<{ ok: true; results: BulkAccountResult[] } | { ok: false; error: string }> {
  const caller = await getCaller();
  if (!caller?.isAdmin) return { ok: false, error: "권한이 없습니다." };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "등록할 계정이 없습니다." };
  if (rows.length > MAX_BULK_ACCOUNTS) return { ok: false, error: `한 번에 ${MAX_BULK_ACCOUNTS}명까지 등록할 수 있습니다.` };

  const { data: depts, error } = await createAdminClient().from("departments").select("id, name");
  if (error) return { ok: false, error: "부서 목록을 불러오지 못했습니다." };
  const deptId = (name: string) =>
    depts.find((d) => d.name.replace(/\s/g, "") === name.replace(/\s/g, ""))?.id ?? null;

  const results: BulkAccountResult[] = [];
  const seen = new Set<string>();
  // 한 명씩 차례로 (Supabase 요청 제한을 넘지 않도록)
  for (const r of rows) {
    const loginId = String(r.loginId ?? "").trim().toLowerCase();
    const name = String(r.name ?? "").trim();
    const fail = (e: string) => results.push({ loginId, name, ok: false, error: e });

    const role = ROLE_BY_LABEL[String(r.role ?? "").trim()];
    if (!role) { fail("역할은 관리자/교역자/서기/교사 중 하나여야 합니다."); continue; }
    const departmentId = role === "admin" ? null : deptId(String(r.department ?? ""));
    if (role !== "admin" && departmentId == null) { fail(`'${r.department}' 부서가 없습니다.`); continue; }
    if (seen.has(loginId)) { fail("파일 안에서 아이디가 중복됩니다."); continue; }
    seen.add(loginId);

    const password = generatePassword();
    const checked = validateNewAccount({ loginId, name, password, role, departmentId });
    if ("error" in checked) { fail(checked.error); continue; }
    const res = await insertAccount(checked.value);
    results.push(res.ok ? { loginId, name, ok: true, password } : { loginId, name, ok: false, error: res.error });
  }
  return { ok: true, results };
}

export async function resetPassword(targetUserId: string, newPassword: string): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;
  const pwError = validatePassword(String(newPassword ?? ""));
  if (pwError) return { ok: false, error: pwError };
  // 이 함수는 본인 변경용. 관리자가 다른 사람 비밀번호를 바꿀 때는 adminResetPassword / adminSetPassword
  if (targetUserId !== caller.userId) return DENIED;
  return setPassword(targetUserId, newPassword);
}

/** 관리자 전용: 무작위 초기 비밀번호로 초기화하고, 그 비밀번호를 한 번만 돌려준다 */
export async function adminResetPassword(
  targetUserId: string,
): Promise<{ ok: true; password: string } | { ok: false; error: string }> {
  const caller = await getCaller();
  if (!caller?.isAdmin) return { ok: false, error: "권한이 없습니다." };
  if (targetUserId === caller.userId) return { ok: false, error: "본인 비밀번호는 내 정보 수정에서 바꿔 주세요." };
  const password = generatePassword();
  const res = await setPassword(targetUserId, password);
  return res.ok ? { ok: true, password } : res;
}

/** 관리자 전용: 다른 계정의 비밀번호를 관리자가 정한 값으로 지정 */
export async function adminSetPassword(targetUserId: string, newPassword: string): Promise<Result> {
  const caller = await getCaller();
  if (!caller?.isAdmin) return DENIED;
  if (targetUserId === caller.userId) return { ok: false, error: "본인 비밀번호는 내 정보 수정에서 바꿔 주세요." };
  const pwError = validatePassword(String(newPassword ?? ""));
  if (pwError) return { ok: false, error: pwError };
  const { data: target } = await createAdminClient().from("staff").select("user_id").eq("user_id", targetUserId).maybeSingle();
  if (!target) return { ok: false, error: "계정을 찾을 수 없습니다." };
  return setPassword(targetUserId, newPassword);
}

async function setPassword(userId: string, password: string): Promise<Result> {
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password });
  if (error) {
    console.error("updateUser failed", error);
    return { ok: false, error: "비밀번호를 바꾸지 못했습니다." };
  }
  return { ok: true };
}

export async function deleteAccount(targetUserId: string): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;
  // 계정 삭제(회수)도 관리자만
  if (!caller.isAdmin) return DENIED;
  if (targetUserId === caller.userId) return { ok: false, error: "본인 계정은 삭제할 수 없습니다." };

  // auth.users 삭제 시 staff, department_staff 는 cascade 로 함께 삭제됨
  const { error } = await createAdminClient().auth.admin.deleteUser(targetUserId);
  if (error) {
    console.error("deleteUser failed", error);
    return { ok: false, error: "계정을 삭제하지 못했습니다." };
  }
  return { ok: true };
}

/** 관리자 전용: 기존 계정을 다른 부서에 추가하거나 역할 변경 */
export async function setDepartmentRole(
  targetUserId: string,
  departmentId: number,
  role: StaffRole | null, // null 이면 부서에서 제외
): Promise<Result> {
  const caller = await getCaller();
  if (!caller?.isAdmin) return DENIED;
  if (role !== null && !isStaffRole(role)) return { ok: false, error: "역할이 올바르지 않습니다." };
  const admin = createAdminClient();
  const { error } =
    role === null
      ? await admin.from("department_staff").delete()
          .eq("user_id", targetUserId).eq("department_id", departmentId)
      : await admin.from("department_staff")
          .upsert({ user_id: targetUserId, department_id: departmentId, role },
            { onConflict: "department_id,user_id" });
  if (error) {
    console.error("setDepartmentRole failed", error);
    return { ok: false, error: "변경하지 못했습니다." };
  }
  return { ok: true };
}

/* ---------------- 이름 / 역할 수정 ---------------- */

function cleanName(name: unknown): string | null {
  const n = String(name ?? "").trim();
  return n && n.length <= 30 ? n : null;
}

/** 누구나: 본인 이름 변경 */
export async function updateMyName(name: string): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;
  const n = cleanName(name);
  if (!n) return { ok: false, error: "이름을 1~30자로 입력해 주세요." };
  const { error } = await createAdminClient().from("staff").update({ name: n }).eq("user_id", caller.userId);
  if (error) {
    console.error("updateMyName failed", error);
    return { ok: false, error: "이름을 바꾸지 못했습니다." };
  }
  return { ok: true };
}

/**
 * 관리자 전용: 계정의 이름·아이디·역할 변경
 * - loginId 를 주면 로그인 아이디도 변경 (로그인용 이메일도 함께 바뀜, 비밀번호는 그대로)
 * - role 이 null 이면 역할은 그대로
 * - role 이 'admin' 이면 관리자로 지정 (모든 부서)
 * - role 이 교역자/서기/교사면 해당 부서에서의 역할로 지정 (관리자였다면 관리자 해제)
 * - isOverseer 를 주면 교육목사(모든 부서 보기 전용) 권한을 켜거나 끔. 주지 않으면 그대로
 */
export async function adminUpdateAccount(
  targetUserId: string,
  input: { name: string; loginId?: string; role: StaffRole | "admin" | null; departmentId: number | null; isOverseer?: boolean },
): Promise<Result> {
  const caller = await getCaller();
  if (!caller?.isAdmin) return DENIED;
  if (input.isOverseer !== undefined && typeof input.isOverseer !== "boolean") {
    return { ok: false, error: "교육목사 설정 값이 올바르지 않습니다." };
  }
  const name = cleanName(input.name);
  if (!name) return { ok: false, error: "이름을 1~30자로 입력해 주세요." };
  const role = input.role;
  if (role !== null && role !== "admin" && !isStaffRole(role)) return { ok: false, error: "역할이 올바르지 않습니다." };

  const admin = createAdminClient();
  const { data: target } = await admin.from("staff").select("is_admin, login_id").eq("user_id", targetUserId).maybeSingle();
  if (!target) return { ok: false, error: "계정을 찾을 수 없습니다." };

  const fail = (e: unknown) => {
    console.error("adminUpdateAccount failed", e);
    return { ok: false as const, error: "변경하지 못했습니다." };
  };

  // 아이디 변경 검사 (실제 변경은 아래에서)
  let newLoginId: string | null = null;
  if (input.loginId !== undefined) {
    const id = String(input.loginId ?? "").trim().toLowerCase();
    if (!LOGIN_ID_PATTERN.test(id)) return { ok: false, error: `아이디 형식: ${LOGIN_ID_RULE}` };
    if (id !== target.login_id) {
      const { data: taken } = await admin.from("staff").select("user_id").eq("login_id", id).maybeSingle();
      if (taken) return { ok: false, error: "이미 사용 중인 아이디입니다." };
      newLoginId = id;
    }
  }

  if (role !== null && role !== "admin") {
    const departmentId = Number(input.departmentId);
    if (!Number.isInteger(departmentId)) return { ok: false, error: "부서를 선택해 주세요." };
    // 본인의 관리자 권한은 스스로 해제할 수 없음 (관리자가 아무도 없게 되는 것 방지)
    if (target.is_admin && targetUserId === caller.userId) {
      return { ok: false, error: "본인의 관리자 권한은 해제할 수 없습니다. 다른 관리자에게 요청해 주세요." };
    }
    const { error } = await admin.from("department_staff")
      .upsert({ user_id: targetUserId, department_id: departmentId, role }, { onConflict: "department_id,user_id" });
    if (error) return fail(error);
  }

  // 로그인은 '아이디@도메인' 이메일로 하므로 인증 계정의 이메일도 함께 변경
  if (newLoginId) {
    const started = Date.now();
    const { error } = await admin.auth.admin.updateUserById(targetUserId, {
      email: loginIdToEmail(newLoginId),
      email_confirm: true,
    });
    // 아이디 변경이 느린 원인 확인용 (개인정보 없이 소요 시간만 기록)
    console.info(`[adminUpdateAccount] auth email update took ${Date.now() - started}ms`);
    if (error) {
      console.error("adminUpdateAccount email change failed", error);
      return { ok: false, error: "아이디를 바꾸지 못했습니다. 이미 사용 중일 수 있습니다." };
    }
  }

  const update: { name: string; login_id?: string; is_admin?: boolean; is_overseer?: boolean } = { name };
  if (newLoginId) update.login_id = newLoginId;
  if (input.isOverseer !== undefined) update.is_overseer = input.isOverseer;
  if (role === "admin") update.is_admin = true;
  else if (role !== null) update.is_admin = false;
  const { error } = await admin.from("staff").update(update).eq("user_id", targetUserId);
  if (error) {
    // 명부 변경이 실패하면 로그인 이메일을 원래대로 되돌려 둘이 어긋나지 않게 함
    if (newLoginId) {
      await admin.auth.admin.updateUserById(targetUserId, { email: loginIdToEmail(target.login_id), email_confirm: true });
    }
    return fail(error);
  }
  return { ok: true };
}
