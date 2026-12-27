"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ROLE_RANK, type DepartmentStaff, type Staff } from "@/lib/types";

/** 화면 표시용 내 권한 정보. 실제 권한 검사는 DB(RLS)와 서버 액션이 한다. */
export function useMe() {
  const [me, setMe] = useState<Staff | null>(null);
  const [memberships, setMemberships] = useState<DepartmentStaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      // 화면 표시용이므로 브라우저에 저장된 세션을 바로 사용 (네트워크 요청 없음)
      // 실제 권한은 DB(RLS)가 확인한다
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) { setLoading(false); return; }
      const [s, m] = await Promise.all([
        supabase.from("staff").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("department_staff").select("*").eq("user_id", user.id),
      ]);
      const err = s.error ?? m.error;
      if (err) setError(err.message);
      setMe((s.data as Staff) ?? null);
      setMemberships((m.data ?? []) as DepartmentStaff[]);
      setLoading(false);
    })();
  }, []);

  /** 부서에서 내 서열 (관리자 99, 교역자 3, 서기 2, 교사 1, 없음 0) */
  const rankIn = (departmentId: number | undefined | null) => {
    if (!me) return 0;
    if (me.is_admin) return 99;
    const m = memberships.find((x) => x.department_id === departmentId);
    return m ? ROLE_RANK[m.role] : 0;
  };
  // 반/학생/계정 관리: 관리자, 교역자, 서기
  const canManage = (departmentId: number | undefined | null) => rankIn(departmentId) >= ROLE_RANK.secretary;

  // 이 부서의 교역자인가 (결석 사유·학생 메모 열람용. 관리자도 아니면 false)
  const isPastorOf = (departmentId: number | undefined | null) =>
    memberships.some((m) => m.department_id === departmentId && m.role === "pastor");

  // 교육목사: 모든 부서를 볼 수만 있음 (자기 부서에서는 원래 역할 그대로)
  const isOverseer = !!me?.is_overseer;
  // 이 부서를 보기만 하는가 (소속이 아닌데 교육목사라서 보이는 부서)
  const isViewOnly = (departmentId: number | undefined | null) => rankIn(departmentId) === 0 && isOverseer;

  return { me, memberships, loading, error, canManage, rankIn, isPastorOf, isOverseer, isViewOnly, isAdmin: !!me?.is_admin };
}
