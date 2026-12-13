"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LOGIN_ID_PATTERN, LOGIN_ID_RULE, loginIdToEmail, validatePassword } from "@/lib/auth";
import { ROLE_RANK, type DepartmentStaff, type StaffRole } from "@/lib/types";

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

/** 호출자의 해당 부서 서열 (관리자 99, 소속 없음 0) */
function rankIn(caller: Caller, departmentId: number): number {
  if (caller.isAdmin) return 99;
  const role = caller.roles.get(departmentId);
  return role ? ROLE_RANK[role] : 0;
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

/** 다른 계정을 관리해도 되는지: 대상이 소속된 모든 부서에서 내 서열이 대상보다 높을 때 */
async function canManageAccount(caller: Caller, targetUserId: string): Promise<boolean> {
  if (caller.isAdmin) return true;
  const admin = createAdminClient();
  const [{ data: target }, { data: memberships }] = await Promise.all([
    admin.from("staff").select("is_admin").eq("user_id", targetUserId).maybeSingle(),
    admin.from("department_staff").select("department_id, role").eq("user_id", targetUserId),
  ]);
  if (!target || target.is_admin) return false;
  const list = (memberships ?? []) as Pick<DepartmentStaff, "department_id" | "role">[];
  if (list.length === 0) return false;
  return list.every((m) => isStaffRole(m.role) && rankIn(caller, m.department_id) > ROLE_RANK[m.role]);
}

const DENIED: Result = { ok: false, error: "권한이 없습니다." };

export async function createAccount(input: {
  loginId: string;
  name: string;
  password: string;
  departmentId: number | null;
  role: StaffRole | "admin";
}): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;

  const loginId = String(input.loginId ?? "").trim().toLowerCase();
  const name = String(input.name ?? "").trim();
  const password = String(input.password ?? "");
  const role = input.role;
  const departmentId = input.departmentId == null ? null : Number(input.departmentId);

  if (!LOGIN_ID_PATTERN.test(loginId)) return { ok: false, error: `아이디 형식: ${LOGIN_ID_RULE}` };
  if (!name || name.length > 30) return { ok: false, error: "이름을 1~30자로 입력해 주세요." };
  const pwError = validatePassword(password);
  if (pwError) return { ok: false, error: pwError };
  if (role !== "admin" && !isStaffRole(role)) return { ok: false, error: "역할이 올바르지 않습니다." };

  // 권한: 관리자 계정은 관리자만, 그 외에는 해당 부서에서 나보다 낮은 역할만
  //   교역자 -> 서기/교사, 서기 -> 교사
  if (role === "admin") {
    if (!caller.isAdmin) return DENIED;
  } else {
    if (departmentId == null || !Number.isInteger(departmentId)) return { ok: false, error: "부서를 선택해 주세요." };
    if (rankIn(caller, departmentId) <= ROLE_RANK[role]) return DENIED;
  }

  const admin = createAdminClient();
  const { data: exists } = await admin.from("staff").select("user_id").eq("login_id", loginId).maybeSingle();
  if (exists) return { ok: false, error: "이미 사용 중인 아이디입니다." };

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: loginIdToEmail(loginId),
    password,
    email_confirm: true,
  });
  if (createError || !created.user) {
    console.error("createUser failed", createError);
    return { ok: false, error: "계정을 만들지 못했습니다. 아이디가 이미 있는지 확인해 주세요." };
  }
  const userId = created.user.id;

  const { error: staffError } = await admin
    .from("staff")
    .insert({ user_id: userId, login_id: loginId, name, is_admin: role === "admin" });
  let linkError = null;
  if (!staffError && role !== "admin") {
    ({ error: linkError } = await admin
      .from("department_staff")
      .insert({ department_id: departmentId, user_id: userId, role }));
  }
  if (staffError || linkError) {
    console.error("staff insert failed", staffError ?? linkError);
    await admin.auth.admin.deleteUser(userId); // 반쯤 만들어진 계정 정리
    return { ok: false, error: "계정 정보를 저장하지 못했습니다." };
  }
  return { ok: true };
}

export async function resetPassword(targetUserId: string, newPassword: string): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;
  const pwError = validatePassword(String(newPassword ?? ""));
  if (pwError) return { ok: false, error: pwError };
  if (targetUserId !== caller.userId && !(await canManageAccount(caller, targetUserId))) return DENIED;

  const { error } = await createAdminClient().auth.admin.updateUserById(targetUserId, {
    password: newPassword,
  });
  if (error) {
    console.error("updateUser failed", error);
    return { ok: false, error: "비밀번호를 바꾸지 못했습니다." };
  }
  return { ok: true };
}

export async function deleteAccount(targetUserId: string): Promise<Result> {
  const caller = await getCaller();
  if (!caller) return DENIED;
  if (targetUserId === caller.userId) return { ok: false, error: "본인 계정은 삭제할 수 없습니다." };
  if (!(await canManageAccount(caller, targetUserId))) return DENIED;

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
