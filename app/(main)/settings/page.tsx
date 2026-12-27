"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useDepartments } from "@/lib/useDepartments";
import { useMe } from "@/lib/useMe";
import DepartmentSelect from "@/components/DepartmentSelect";
import PasswordInput from "@/components/PasswordInput";
import AccountBulkImport from "@/components/AccountBulkImport";
import { adminResetPassword, adminSetPassword, adminUpdateAccount, createAccount, deleteAccount, resetPassword, updateMyName } from "@/app/actions/accounts";
import { LOGIN_ID_RULE, NAME_CHANGED_EVENT, PASSWORD_MIN_LENGTH, loginIdToEmail, validatePassword } from "@/lib/auth";
import { afterSelfEdit } from "@/lib/selfEdit";
import { ROLE_LABEL, ROLE_RANK, type ClassRow, type Department, type DepartmentStaff, type Staff, type StaffRole } from "@/lib/types";

/** 탭: 계정 관리 / 내 정보 수정 / 부서 관리(관리자) / 각 부서 관리(목록에서 부서 선택) */
type TabKey = "accounts" | "me" | "departments" | "department";

export default function SettingsPage() {
  // 주소의 ?tab= 값을 읽으므로 Suspense 로 감싼다
  return (
    <Suspense fallback={<p>불러오는 중...</p>}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const deps = useDepartments();
  const { me, memberships, isAdmin, canManage, loading, error } = useMe();
  const tabParam = useSearchParams().get("tab") as TabKey | null; // 상단 이름 클릭 시 ?tab=me
  const [tab, setTab] = useState<TabKey | null>(tabParam);
  // 설정 화면에 있는 상태에서 상단 이름을 눌러도 탭이 바뀌게
  const [prevParam, setPrevParam] = useState(tabParam);
  if (tabParam !== prevParam) {
    setPrevParam(tabParam);
    if (tabParam) setTab(tabParam);
  }
  const [bulkOpen, setBulkOpen] = useState(false);
  const [accountsAll, setAccountsAll] = useState(false); // 계정 관리: '전체' 선택
  const [accountsVersion, setAccountsVersion] = useState(0); // 일괄 등록 후 계정 목록 새로고침용

  if (loading || deps.loading) return <p>불러오는 중...</p>;
  if (error) {
    return <p className="error">계정 정보를 불러오지 못했습니다: {error}</p>;
  }
  if (!me) {
    return <p className="notice">이 계정에는 아직 권한이 없습니다. 관리자에게 문의해 주세요. (staff 테이블에 등록되지 않은 계정)</p>;
  }

  const myRoles = isAdmin
    ? "관리자"
    : memberships
        .map((m) => `${deps.departments.find((d) => d.id === m.department_id)?.name ?? ""} ${ROLE_LABEL[m.role]}`)
        .join(", ");

  // 보이는 탭은 권한에 따라 다름 (실제 권한 검사는 DB 와 서버가 함)
  const managed = deps.departments.filter((d) => canManage(d.id));
  const tabs: { key: TabKey; label: string }[] = [
    // 계정 관리: 관리자, 교역자, 서기 (관리할 부서가 있을 때만)
    ...(managed.length > 0 ? [{ key: "accounts" as const, label: "계정 관리" }] : []),
    { key: "me", label: "내 정보 수정" },
    ...(isAdmin ? [{ key: "departments" as const, label: "부서 관리" }] : []),
    ...(managed.length > 0 ? [{ key: "department" as const, label: "각 부서 관리" }] : []),
  ];
  const current = tabs.find((t) => t.key === tab)?.key ?? tabs[0].key;
  // 부서 선택: 관리 가능한 부서 중에서 (계정 관리, 각 부서 관리 탭이 같은 선택을 공유)
  const managedDept = managed.find((d) => d.id === deps.selected?.id) ?? managed[0];
  const accountDept = managedDept;

  return (
    <>
      <h1>설정</h1>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={current === t.key}
            className={current === t.key ? "tab active" : "tab"} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {current === "accounts" && (
        <>
          {accountDept && (
            <>
              <div className="toolbar">
                <DepartmentSelect departments={managed} selected={accountDept}
                  onChange={(id) => { setAccountsAll(false); deps.setSelectedId(id); }}
                  allSelected={accountsAll} onSelectAll={() => setAccountsAll(true)} />
                {isAdmin && !bulkOpen && (
                  <button className="secondary" onClick={() => setBulkOpen(true)}>계정 일괄 등록</button>
                )}
              </div>
              {isAdmin && bulkOpen && (
                <AccountBulkImport departments={deps.departments}
                  onDone={() => setAccountsVersion((v) => v + 1)} onClose={() => setBulkOpen(false)} />
              )}
              {accountsAll ? (
                <AllAccounts key={`all-${accountsVersion}`} departments={managed} me={me} isAdmin={isAdmin} />
              ) : (
                <AccountsManager key={`a${accountDept.id}-${accountsVersion}`} department={accountDept} me={me} isAdmin={isAdmin} />
              )}
            </>
          )}
        </>
      )}

      {current === "me" && <MyInfo me={me} roles={myRoles} />}

      {current === "departments" && isAdmin && (
        <DepartmentsAdmin departments={deps.departments} onChange={deps.reload} />
      )}

      {current === "department" && managedDept && (
        <>
          <div className="toolbar">
            <DepartmentSelect departments={managed} selected={managedDept} onChange={deps.setSelectedId} />
          </div>
          <ClassesManager key={`c${managedDept.id}`} department={managedDept} />
        </>
      )}
    </>
  );
}

/* ---------------- 순서 바꾸기 ---------------- */

/** index 번째 항목을 한 칸 위(-1)/아래(+1)로 옮기고 sort_order 를 0,1,2... 로 다시 매긴다 */
async function moveItem(
  supabase: ReturnType<typeof createClient>,
  table: "departments" | "classes",
  items: { id: number; sort_order: number }[],
  index: number,
  dir: -1 | 1,
): Promise<string | null> {
  const target = index + dir;
  if (target < 0 || target >= items.length) return null;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  const results = await Promise.all(
    next.map((item, i) =>
      item.sort_order === i ? null : supabase.from(table).update({ sort_order: i }).eq("id", item.id),
    ),
  );
  return results.find((r) => r?.error)?.error?.message ?? null;
}

function MoveButtons({ index, count, onMove }: { index: number; count: number; onMove: (dir: -1 | 1) => void }) {
  return (
    <span className="move">
      <button className="secondary" disabled={index === 0} onClick={() => onMove(-1)} aria-label="위로">▲</button>
      <button className="secondary" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="아래로">▼</button>
    </span>
  );
}

/* ---------------- 내 정보 수정 ---------------- */

/** 본인 이름·비밀번호 변경 */
function MyInfo({ me, roles }: { me: Staff; roles: string }) {
  const [name, setName] = useState(me.name); // 화면에 보이는 내 이름
  const [nameInput, setNameInput] = useState(me.name);
  const [nameMsg, setNameMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSaveName(e: React.FormEvent) {
    e.preventDefault();
    const res = await updateMyName(nameInput);
    if (res.ok) {
      setName(nameInput.trim());
      window.dispatchEvent(new CustomEvent(NAME_CHANGED_EVENT, { detail: nameInput.trim() }));
    }
    setNameMsg(res.ok ? { ok: true, text: "이름을 바꿨습니다." } : { ok: false, text: res.error });
  }

  async function onSavePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (next !== confirm) return setMsg({ ok: false, text: "새 비밀번호가 서로 다릅니다." });
    const err = validatePassword(next);
    if (err) return setMsg({ ok: false, text: err });
    setBusy(true);
    // 현재 비밀번호 확인
    const check = await createClient().auth.signInWithPassword({
      email: loginIdToEmail(me.login_id),
      password: current,
    });
    if (check.error) {
      setBusy(false);
      return setMsg({ ok: false, text: "현재 비밀번호가 올바르지 않습니다." });
    }
    const res = await resetPassword(me.user_id, next);
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: res.error });
    setCurrent(""); setNext(""); setConfirm("");
    setMsg({ ok: true, text: "비밀번호를 변경했습니다." });
  }

  return (
    <section className="card">
      <h2>내 정보</h2>
      <p>
        {name} (아이디: <code>{me.login_id}</code>) · {roles || "담당 부서 없음"}
      </p>
      <p className="muted">아이디와 역할은 관리자만 바꿀 수 있습니다.</p>

      <h3>이름 변경</h3>
      <form className="row-form" onSubmit={onSaveName}>
        <input value={nameInput} aria-label="이름" maxLength={30} onChange={(e) => setNameInput(e.target.value)} required />
        <button type="submit" disabled={nameInput.trim() === name || !nameInput.trim()}>이름 변경</button>
      </form>
      {nameMsg && <p className={nameMsg.ok ? "success" : "error"}>{nameMsg.text}</p>}

      <h3>비밀번호 변경</h3>
      <form onSubmit={onSavePassword} className="row-form">
        <PasswordInput placeholder="현재 비밀번호" value={current} autoComplete="current-password"
          onChange={(e) => setCurrent(e.target.value)} required />
        <PasswordInput placeholder={`새 비밀번호 (${PASSWORD_MIN_LENGTH}자 이상, 영문+숫자)`} value={next}
          autoComplete="new-password" onChange={(e) => setNext(e.target.value)} required />
        <PasswordInput placeholder="새 비밀번호 확인" value={confirm} autoComplete="new-password"
          onChange={(e) => setConfirm(e.target.value)} required />
        <button type="submit" disabled={busy}>비밀번호 변경</button>
      </form>
      {msg && <p className={msg.ok ? "success" : "error"}>{msg.text}</p>}
    </section>
  );
}

/* ---------------- 부서 (관리자) ---------------- */

function DepartmentsAdmin({ departments, onChange }: { departments: Department[]; onChange: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    setError(error ? error.message : null);
    onChange();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await run(supabase.from("departments").insert({ name: name.trim(), sort_order: departments.length }));
    setName("");
  }

  function remove(d: Department) {
    const typed = prompt(
      `'${d.name}' 부서를 삭제하면 이 부서의 반, 학생, 출석, 달란트 기록이 모두 삭제되고 되돌릴 수 없습니다.\n삭제하려면 부서 이름을 그대로 입력하세요.`,
    );
    if (typed !== d.name) return;
    run(supabase.from("departments").delete().eq("id", d.id));
  }

  return (
    <section className="card">
      <h2>부서 관리 <span className="muted">(관리자)</span></h2>
      <table>
        <thead>
          <tr><th>순서</th><th>부서 이름</th><th>달란트 사용</th><th>출석 시 기본 달란트</th><th></th></tr>
        </thead>
        <tbody>
          {departments.map((d, i) => (
            <tr key={d.id}>
              <td>
                <MoveButtons index={i} count={departments.length}
                  onMove={async (dir) => { setError(await moveItem(supabase, "departments", departments, i, dir)); onChange(); }} />
              </td>
              <td>
                <input defaultValue={d.name} aria-label="부서 이름"
                  onBlur={(e) => e.target.value.trim() && e.target.value !== d.name &&
                    run(supabase.from("departments").update({ name: e.target.value.trim() }).eq("id", d.id))} />
              </td>
              <td>
                <input type="checkbox" checked={d.uses_talent} aria-label="달란트 사용"
                  onChange={(e) => run(supabase.from("departments").update({ uses_talent: e.target.checked }).eq("id", d.id))} />
              </td>
              <td>
                <input type="number" min={0} className="talent" defaultValue={d.default_talent}
                  disabled={!d.uses_talent} aria-label="기본 달란트"
                  onBlur={(e) => Number(e.target.value) !== d.default_talent &&
                    run(supabase.from("departments").update({ default_talent: Math.max(0, Number(e.target.value) || 0) }).eq("id", d.id))} />
              </td>
              <td><button className="danger" onClick={() => remove(d)}>삭제</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form onSubmit={add} className="row-form">
        <input placeholder="새 부서 이름 (예: 유치부)" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">부서 추가</button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/* ---------------- 반 (서기/관리자) ---------------- */

function ClassesManager({ department }: { department: Department }) {
  const supabase = useMemo(() => createClient(), []);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [name, setName] = useState("");
  const [teacher, setTeacher] = useState(""); // 새 반의 담임 계정 user_id
  const [teachers, setTeachers] = useState<{ user_id: string; name: string; login_id: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  // 수정 중인 반 (한 번에 하나). teacher 는 담임 계정 user_id ('' = 없음)
  const [editing, setEditing] = useState<{ id: number; name: string; teacher: string } | null>(null);

  const load = useCallback(async () => {
    const [c, t] = await Promise.all([
      supabase.from("classes").select("*")
        .eq("department_id", department.id).order("sort_order").order("id"),
      // 이 부서의 교사 계정 (담임으로 지정할 수 있는 사람)
      supabase.from("department_staff").select("user_id, staff(name, login_id)")
        .eq("department_id", department.id).eq("role", "teacher"),
    ]);
    const err = c.error ?? t.error;
    if (err) setError(err.message);
    setClasses((c.data ?? []) as ClassRow[]);
    type Row = { user_id: string; staff: { name: string; login_id: string } | { name: string; login_id: string }[] | null };
    setTeachers(((t.data ?? []) as Row[])
      .map((r) => {
        const st = Array.isArray(r.staff) ? r.staff[0] : r.staff;
        return { user_id: r.user_id, name: st?.name ?? "(이름 없음)", login_id: st?.login_id ?? "" };
      })
      .sort((a, b) => a.name.localeCompare(b.name)));
  }, [supabase, department.id]);

  /** 담임 계정 id → 저장할 값 (표시용 이름도 함께) */
  const teacherFields = (userId: string) => {
    const t = teachers.find((x) => x.user_id === userId);
    return { teacher_user_id: t ? t.user_id : null, teacher_name: t ? t.name : null };
  };
  const teacherLabel = (c: ClassRow) => {
    if (c.teacher_user_id) {
      const t = teachers.find((x) => x.user_id === c.teacher_user_id);
      return t ? `${t.name} (${t.login_id})` : <span className="muted">{c.teacher_name ?? "?"} (이 부서 교사 아님)</span>;
    }
    return c.teacher_name
      ? <span className="muted">{c.teacher_name} (계정 미연결)</span>
      : <span className="muted">-</span>;
  };
  const teacherSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      <option value="">담임 없음</option>
      {teachers.map((t) => <option key={t.user_id} value={t.user_id}>{t.name} ({t.login_id})</option>)}
    </select>
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    setError(error ? (error.message.includes("duplicate") ? "같은 이름의 반이 이미 있습니다." : error.message) : null);
    load();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await run(supabase.from("classes").insert({
      department_id: department.id, name: name.trim(),
      ...teacherFields(teacher), sort_order: classes.length,
    }));
    setName(""); setTeacher("");
  }

  async function saveEdit() {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return setError("반 이름을 입력해 주세요.");
    const { error } = await supabase.from("classes")
      .update({ name, ...teacherFields(editing.teacher) }).eq("id", editing.id);
    if (error) {
      setError(error.message.includes("duplicate") ? "같은 이름의 반이 이미 있습니다." : error.message);
      return;
    }
    setError(null);
    setEditing(null);
    load();
  }

  function remove(c: ClassRow) {
    if (!confirm(`'${c.name}'을(를) 삭제할까요?\n이 반 학생들은 삭제되지 않고 '반 미배정'으로 바뀝니다.`)) return;
    run(supabase.from("classes").delete().eq("id", c.id));
  }

  return (
    <section className="card">
      <h2>{department.name} 반 관리</h2>
      {classes.length === 0 ? <p className="muted">아직 반이 없습니다.</p> : (
        <table>
          <thead><tr><th>순서</th><th>반 이름</th><th>담임 교사</th><th></th></tr></thead>
          <tbody>
            {classes.map((c, i) => (
              <tr key={c.id}>
                <td>
                  <MoveButtons index={i} count={classes.length}
                    onMove={async (dir) => { setError(await moveItem(supabase, "classes", classes, i, dir)); load(); }} />
                </td>
                {editing?.id === c.id ? (
                  <>
                    <td>
                      <input value={editing.name} aria-label="반 이름" autoFocus
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                        onKeyDown={(e) => e.key === "Enter" && saveEdit()} />
                    </td>
                    <td>
                      {teacherSelect(editing.teacher, (v) => setEditing({ ...editing, teacher: v }), "담임 교사")}
                    </td>
                    <td className="actions">
                      <button onClick={saveEdit}>저장</button>
                      <button className="secondary" onClick={() => { setEditing(null); setError(null); }}>취소</button>
                    </td>
                  </>
                ) : (
                  <>
                    <td>{c.name}</td>
                    <td>{teacherLabel(c)}</td>
                    <td className="actions">
                      <button className="secondary"
                        onClick={() => setEditing({ id: c.id, name: c.name, teacher: c.teacher_user_id ?? "" })}>수정</button>
                      <button className="danger" onClick={() => remove(c)}>삭제</button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form onSubmit={add} className="row-form">
        <input placeholder="반 이름 (예: 1반)" value={name} onChange={(e) => setName(e.target.value)} />
        {teacherSelect(teacher, setTeacher, "새 반 담임 교사")}
        <button type="submit">반 추가</button>
      </form>
      <p className="muted small">
        교사 계정은 <b>담임으로 지정된 반의 학생만</b> 보고 출석을 체크할 수 있습니다. 새친구는 서기·교역자가 관리합니다.
        {teachers.length === 0 && " 이 부서에 교사 계정이 없으면 먼저 계정 관리에서 만들어 주세요."}
      </p>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/* ---------------- 계정 (서기/관리자) ---------------- */

type Account = Staff & { role: StaffRole };

function AccountsManager({ department, me, isAdmin }: { department: Department; me: Staff; isAdmin: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [admins, setAdmins] = useState<Staff[]>([]);
  const [form, setForm] = useState({ loginId: "", name: "", password: "", role: "teacher" as StaffRole | "admin" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetInfo, setResetInfo] = useState<{ name: string; loginId: string; password: string } | null>(null);
  const [pwTarget, setPwTarget] = useState<Staff | null>(null); // 비밀번호 직접 지정 대상
  // 수정 중인 계정 (관리자만). role 이 null 이면 이름만 수정
  const [editRow, setEditRow] = useState<{ userId: string; name: string; loginId: string; role: StaffRole | "admin" | null } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data: links } = await supabase.from("department_staff").select("*").eq("department_id", department.id);
    const list = (links ?? []) as DepartmentStaff[];
    const ids = list.map((l) => l.user_id);
    const { data: staff } = ids.length
      ? await supabase.from("staff").select("*").in("user_id", ids)
      : { data: [] };
    const byId = new Map(((staff ?? []) as Staff[]).map((s) => [s.user_id, s]));
    setAccounts(
      list.filter((l) => byId.has(l.user_id))
        .map((l) => ({ ...byId.get(l.user_id)!, role: l.role }))
        .sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role] || a.name.localeCompare(b.name)),
    );
    if (isAdmin) {
      const { data } = await supabase.from("staff").select("*").eq("is_admin", true).order("name");
      setAdmins((data ?? []) as Staff[]);
    }
  }, [supabase, department.id, isAdmin]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await createAccount({ ...form, departmentId: form.role === "admin" ? null : department.id });
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: res.error });
    setMsg({ ok: true, text: `계정을 만들었습니다. 아이디 '${form.loginId.trim().toLowerCase()}'와 비밀번호를 본인에게 직접 전달하고, 첫 로그인 후 비밀번호를 바꾸도록 안내해 주세요.` });
    setForm({ loginId: "", name: "", password: "", role: "teacher" });
    load();
  }

  /** 관리자: 무작위 비밀번호로 초기화 (결과를 한 번만 보여줌) */
  async function onResetRandom(a: Staff) {
    if (!confirm(`${a.name}(${a.login_id})의 비밀번호를 새 무작위 비밀번호로 초기화할까요?`)) return;
    setPwTarget(null);
    const res = await adminResetPassword(a.user_id);
    setResetInfo(res.ok ? { name: a.name, loginId: a.login_id, password: res.password } : null);
    setMsg(res.ok ? null : { ok: false, text: res.error });
  }



  async function onDelete(a: Staff) {
    if (!confirm(`${a.name}(${a.login_id}) 계정을 삭제할까요? 이 사람은 더 이상 로그인할 수 없습니다.`)) return;
    const res = await deleteAccount(a.user_id);
    setMsg(res.ok ? { ok: true, text: "계정을 삭제했습니다." } : { ok: false, text: res.error });
    load();
  }

  // 다른 사람 계정의 비밀번호·삭제는 관리자만 (화면 표시용, 최종 판단은 서버가 함)
  const canEdit = (a: Account | Staff) => isAdmin && a.user_id !== me.user_id;

  async function saveEdit() {
    if (!editRow || saving) return; // 저장 중 중복 요청 방지
    setSaving(true);
    const res = await adminUpdateAccount(editRow.userId, {
      name: editRow.name, loginId: editRow.loginId, role: editRow.role, departmentId: department.id,
    });
    setSaving(false);
    if (!res.ok) return setMsg({ ok: false, text: res.error });
    if (editRow.userId === me.user_id && afterSelfEdit(me, editRow)) return;
    setMsg({ ok: true, text: "계정 정보를 바꿨습니다." });
    setEditRow(null);
    load();
  }

  // inDept: 이 부서 계정 목록이면 역할도 수정 가능, 관리자 목록이면 이름만
  const rows = (list: (Account | Staff)[], label: (a: Account | Staff) => string, inDept: boolean) =>
    list.map((a) => {
      const editing = editRow?.userId === a.user_id;
      const isSelf = a.user_id === me.user_id;
      return (
      <tr key={a.user_id}>
        <td>
          {editing ? (
            <input value={editRow.name} aria-label="이름" autoFocus
              onChange={(e) => setEditRow({ ...editRow, name: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && saveEdit()} />
          ) : a.name}
        </td>
        <td>
          {editing ? (
            <input value={editRow.loginId} aria-label="아이디" size={12} autoCapitalize="none" spellCheck={false}
              onChange={(e) => setEditRow({ ...editRow, loginId: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && saveEdit()} />
          ) : <code>{a.login_id}</code>}
        </td>
        <td>
          {editing && editRow.role !== null ? (
            <select value={editRow.role} aria-label="역할" disabled={isSelf}
              title={isSelf ? "본인의 역할은 바꿀 수 없습니다" : undefined}
              onChange={(e) => setEditRow({ ...editRow, role: e.target.value as StaffRole | "admin" })}>
              <option value="teacher">교사</option>
              <option value="secretary">서기</option>
              <option value="pastor">교역자</option>
              <option value="admin">관리자 (전체 부서)</option>
            </select>
          ) : label(a)}
        </td>
        <td className="actions">
          {isAdmin && (editing ? (
            <>
              <button onClick={saveEdit} disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
              <button className="secondary" onClick={() => setEditRow(null)}>취소</button>
            </>
          ) : (
            <>
              <button className="secondary" onClick={() => setEditRow({
                userId: a.user_id,
                name: a.name,
                loginId: a.login_id,
                role: inDept && !isSelf ? (a.is_admin ? "admin" : (a as Account).role) : null,
              })}>수정</button>
              {canEdit(a) && (
                <>
                  <button className="secondary" onClick={() => onResetRandom(a)} title="무작위 비밀번호로 초기화">비밀번호 초기화</button>
                  <button className="secondary" onClick={() => { setResetInfo(null); setPwTarget(a); }} title="관리자가 정한 비밀번호로 지정">비밀번호 지정</button>
                  <button className="danger" onClick={() => onDelete(a)}>삭제</button>
                </>
              )}
            </>
          ))}
        </td>
      </tr>
      );
    });

  return (
    <section className="card">
      <h2>{department.name} 계정 관리</h2>
      <table>
        <thead><tr><th>이름</th><th>아이디</th><th>역할</th><th></th></tr></thead>
        <tbody>
          {rows(accounts, (a) => (a.is_admin ? `관리자 · ${ROLE_LABEL[(a as Account).role]}` : ROLE_LABEL[(a as Account).role]), true)}
          {accounts.length === 0 && <tr><td colSpan={4} className="muted">이 부서에 등록된 계정이 없습니다.</td></tr>}
        </tbody>
      </table>
      {isAdmin && admins.length > 0 && (
        <>
          <h3>관리자 계정 (전체 부서)</h3>
          <table><tbody>{rows(admins, () => "관리자", false)}</tbody></table>
        </>
      )}

      {isAdmin ? (
      <>
      <h3>새 계정 만들기</h3>
      <form onSubmit={onCreate} className="row-form">
        <input placeholder="아이디" value={form.loginId} title={LOGIN_ID_RULE} autoCapitalize="none"
          onChange={(e) => setForm({ ...form, loginId: e.target.value })} required />
        <input placeholder="이름" value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <PasswordInput placeholder={`초기 비밀번호 (${PASSWORD_MIN_LENGTH}자 이상, 영문+숫자)`} autoComplete="new-password"
          value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole | "admin" })}>
          <option value="teacher">교사</option>
          <option value="secretary">서기</option>
          <option value="pastor">교역자</option>
          <option value="admin">관리자 (전체 부서)</option>
        </select>
        <button type="submit" disabled={busy}>계정 만들기</button>
      </form>
      <p className="muted small">아이디 규칙: {LOGIN_ID_RULE}</p>
      </>
      ) : (
        <p className="muted small">새 계정 만들기와 삭제는 관리자만 할 수 있습니다. 필요하면 관리자에게 요청해 주세요.</p>
      )}
      {resetInfo && <PasswordNotice info={resetInfo} onClose={() => setResetInfo(null)} />}
      {pwTarget && (
        <SetPasswordPanel target={pwTarget} onClose={() => setPwTarget(null)}
          onDone={(t) => { setPwTarget(null); setMsg({ ok: true, text: `${t}의 비밀번호를 지정했습니다. 본인에게 직접 전달해 주세요.` }); }} />
      )}
      {msg && <p className={msg.ok ? "success" : "error"}>{msg.text}</p>}
    </section>
  );
}

/* ---------------- 계정 전체 보기 ---------------- */

/** 계정 관리 '전체': 볼 수 있는 모든 계정을 한 표로 (관리자는 전체, 그 외는 담당 부서 계정) */
function AllAccounts({ departments, me, isAdmin }: { departments: Department[]; me: Staff; isAdmin: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [links, setLinks] = useState<DepartmentStaff[]>([]);
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetInfo, setResetInfo] = useState<{ name: string; loginId: string; password: string } | null>(null);
  const [pwTarget, setPwTarget] = useState<Staff | null>(null); // 비밀번호 직접 지정 대상
  const [editRow, setEditRow] = useState<{ userId: string; name: string; loginId: string; isOverseer: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ loginId: "", name: "", password: "", role: "teacher" as StaffRole | "admin", departmentId: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [l, s] = await Promise.all([
      supabase.from("department_staff").select("*"),
      supabase.from("staff").select("*").order("name"),
    ]);
    if (l.error || s.error) setMsg({ ok: false, text: (l.error ?? s.error)!.message });
    setLinks((l.data ?? []) as DepartmentStaff[]);
    setStaff((s.data ?? []) as Staff[]);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    load();
  }, [load]);

  const deptName = (id: number) => departments.find((d) => d.id === id)?.name ?? "(다른 부서)";
  const sortIndex = (id: number) => departments.findIndex((d) => d.id === id);
  const membership = (userId: string) =>
    links.filter((l) => l.user_id === userId)
      .sort((a, b) => sortIndex(a.department_id) - sortIndex(b.department_id))
      .map((l) => `${deptName(l.department_id)} ${ROLE_LABEL[l.role]}`);

  const rows = staff
    .filter((s) => s.is_admin || links.some((l) => l.user_id === s.user_id))
    .filter((s) => !search.trim() || s.name.includes(search.trim()) || s.login_id.includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(b.is_admin) - Number(a.is_admin) || a.name.localeCompare(b.name));

  async function saveName() {
    if (!editRow || saving) return; // 저장 중 중복 요청 방지
    setSaving(true);
    const res = await adminUpdateAccount(editRow.userId, {
      name: editRow.name, loginId: editRow.loginId, role: null, departmentId: null, isOverseer: editRow.isOverseer,
    });
    setSaving(false);
    if (!res.ok) return setMsg({ ok: false, text: res.error });
    if (editRow.userId === me.user_id && afterSelfEdit(me, editRow)) return;
    setMsg({ ok: true, text: "계정 정보를 바꿨습니다." });
    setEditRow(null);
    load();
  }

  async function onResetRandom(a: Staff) {
    if (!confirm(`${a.name}(${a.login_id})의 비밀번호를 새 무작위 비밀번호로 초기화할까요?`)) return;
    setPwTarget(null);
    const res = await adminResetPassword(a.user_id);
    setResetInfo(res.ok ? { name: a.name, loginId: a.login_id, password: res.password } : null);
    setMsg(res.ok ? null : { ok: false, text: res.error });
  }

  async function onDelete(a: Staff) {
    if (!confirm(`${a.name}(${a.login_id}) 계정을 삭제할까요? 이 사람은 더 이상 로그인할 수 없습니다.`)) return;
    const res = await deleteAccount(a.user_id);
    setMsg(res.ok ? { ok: true, text: "계정을 삭제했습니다." } : { ok: false, text: res.error });
    load();
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await createAccount({
      loginId: form.loginId, name: form.name, password: form.password, role: form.role,
      departmentId: form.role === "admin" ? null : (form.departmentId ? Number(form.departmentId) : null),
    });
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: res.error });
    setMsg({ ok: true, text: `계정을 만들었습니다. 아이디 '${form.loginId.trim().toLowerCase()}'와 비밀번호를 본인에게 직접 전달해 주세요.` });
    setForm({ loginId: "", name: "", password: "", role: "teacher", departmentId: "" });
    load();
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>전체 계정 <span className="muted">({rows.length}명)</span></h2>
        <input placeholder="이름·아이디 검색" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="scroll-x">
        <table>
          <thead><tr><th>이름</th><th>아이디</th><th>소속·역할</th><th></th></tr></thead>
          <tbody>
            {rows.map((a) => {
              const editing = editRow?.userId === a.user_id;
              const isSelf = a.user_id === me.user_id;
              const roles = membership(a.user_id);
              return (
                <tr key={a.user_id}>
                  <td>
                    {editing ? (
                      <input value={editRow.name} aria-label="이름" autoFocus
                        onChange={(e) => setEditRow({ ...editRow, name: e.target.value })}
                        onKeyDown={(e) => e.key === "Enter" && saveName()} />
                    ) : a.name}
                  </td>
                  <td>
                    {editing ? (
                      <input value={editRow.loginId} aria-label="아이디" size={12} autoCapitalize="none" spellCheck={false}
                        onChange={(e) => setEditRow({ ...editRow, loginId: e.target.value })}
                        onKeyDown={(e) => e.key === "Enter" && saveName()} />
                    ) : <code>{a.login_id}</code>}
                  </td>
                  <td className="wrap">
                    {[a.is_admin ? "관리자 (전체 부서)" : null, a.is_overseer ? "교육목사 (전체 부서 보기)" : null, ...roles]
                      .filter(Boolean).join(", ") || <span className="muted">소속 없음</span>}
                    {editing && !a.is_admin && (
                      <label className="inline small overseer-check">
                        <input type="checkbox" checked={editRow.isOverseer}
                          onChange={(e) => setEditRow({ ...editRow, isOverseer: e.target.checked })} />
                        교육목사 (모든 부서 보기)
                      </label>
                    )}
                  </td>
                  <td className="actions">
                    {isAdmin && (editing ? (
                      <>
                        <button onClick={saveName} disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
                        <button className="secondary" onClick={() => setEditRow(null)}>취소</button>
                      </>
                    ) : (
                      <>
                        <button className="secondary" title="역할은 부서를 골라서 바꿀 수 있습니다"
                          onClick={() => setEditRow({ userId: a.user_id, name: a.name, loginId: a.login_id, isOverseer: !!a.is_overseer })}>수정</button>
                        {!isSelf && (
                          <>
                            <button className="secondary" onClick={() => onResetRandom(a)}>비밀번호 초기화</button>
                            <button className="secondary" onClick={() => { setResetInfo(null); setPwTarget(a); }}>비밀번호 지정</button>
                            <button className="danger" onClick={() => onDelete(a)}>삭제</button>
                          </>
                        )}
                      </>
                    ))}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={4} className="muted">계정이 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>
      {isAdmin && <p className="muted small">역할을 바꾸려면 위 목록에서 해당 부서를 골라 주세요.</p>}

      {isAdmin && (
        <>
          <h3>새 계정 만들기</h3>
          <form onSubmit={onCreate} className="row-form">
            <input placeholder="아이디" value={form.loginId} title={LOGIN_ID_RULE} autoCapitalize="none"
              onChange={(e) => setForm({ ...form, loginId: e.target.value })} required />
            <input placeholder="이름" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <PasswordInput placeholder={`초기 비밀번호 (${PASSWORD_MIN_LENGTH}자 이상, 영문+숫자)`} autoComplete="new-password"
              value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <select value={form.role} aria-label="역할"
              onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole | "admin" })}>
              <option value="teacher">교사</option>
              <option value="secretary">서기</option>
              <option value="pastor">교역자</option>
              <option value="admin">관리자 (전체 부서)</option>
            </select>
            {form.role !== "admin" && (
              <select value={form.departmentId} aria-label="부서" required
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
                <option value="">부서 선택</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            <button type="submit" disabled={busy}>계정 만들기</button>
          </form>
          <p className="muted small">아이디 규칙: {LOGIN_ID_RULE}</p>
        </>
      )}

      {resetInfo && <PasswordNotice info={resetInfo} onClose={() => setResetInfo(null)} />}
      {pwTarget && (
        <SetPasswordPanel target={pwTarget} onClose={() => setPwTarget(null)}
          onDone={(t) => { setPwTarget(null); setMsg({ ok: true, text: `${t}의 비밀번호를 지정했습니다. 본인에게 직접 전달해 주세요.` }); }} />
      )}
      {msg && <p className={msg.ok ? "success" : "error"}>{msg.text}</p>}
    </section>
  );
}

/* ---------------- 비밀번호 안내 / 지정 (관리자) ---------------- */

/** 무작위 초기화한 비밀번호를 한 번만 보여 줌 */
function PasswordNotice({ info, onClose }: { info: { name: string; loginId: string; password: string }; onClose: () => void }) {
  return (
    <div className="notice">
      <p>
        🔒 <strong>{info.name}</strong>(<code>{info.loginId}</code>)의 새 비밀번호:{" "}
        <code className="big-code">{info.password}</code>
      </p>
      <p className="small">이 비밀번호는 지금 한 번만 보입니다. 본인에게 직접 전달하고, 로그인 후 설정 → 내 정보 수정에서 바로 바꾸도록 안내해 주세요.</p>
      <div className="actions">
        <button className="secondary" onClick={() => navigator.clipboard?.writeText(info.password)}>복사</button>
        <button className="secondary" onClick={onClose}>확인 (숨기기)</button>
      </div>
    </div>
  );
}

/** 관리자가 다른 계정의 비밀번호를 직접 정함 */
function SetPasswordPanel({ target, onClose, onDone }: { target: Staff; onClose: () => void; onDone: (label: string) => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = `${target.name}(${target.login_id})`;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setError("두 비밀번호가 서로 다릅니다.");
    const err = validatePassword(pw);
    if (err) return setError(err);
    setBusy(true);
    const res = await adminSetPassword(target.user_id, pw);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onDone(label);
  }

  return (
    <div className="notice">
      <div className="card-head">
        <p>🔒 <strong>{label}</strong>의 비밀번호 지정</p>
        <button type="button" className="close-x" onClick={onClose} aria-label="닫기" title="닫기">×</button>
      </div>
      <form className="row-form" onSubmit={onSubmit}>
        <PasswordInput placeholder={`새 비밀번호 (${PASSWORD_MIN_LENGTH}자 이상, 영문+숫자)`} value={pw}
          autoComplete="new-password" autoFocus onChange={(e) => setPw(e.target.value)} required />
        <PasswordInput placeholder="새 비밀번호 확인" value={pw2}
          autoComplete="new-password" onChange={(e) => setPw2(e.target.value)} required />
        <button type="submit" disabled={busy}>{busy ? "저장 중..." : "지정"}</button>
      </form>
      <p className="small">지정한 비밀번호는 본인에게 직접 전달하고, 로그인 후 설정 → 내 정보 수정에서 바꾸도록 안내해 주세요.</p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
