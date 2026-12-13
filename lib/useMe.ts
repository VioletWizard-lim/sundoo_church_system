"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { DepartmentStaff, Staff } from "@/lib/types";

/** 화면 표시용 내 권한 정보. 실제 권한 검사는 DB(RLS)와 서버 액션이 한다. */
export function useMe() {
  const [me, setMe] = useState<Staff | null>(null);
  const [memberships, setMemberships] = useState<DepartmentStaff[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      const [s, m] = await Promise.all([
        supabase.from("staff").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("department_staff").select("*").eq("user_id", user.id),
      ]);
      setMe((s.data as Staff) ?? null);
      setMemberships((m.data ?? []) as DepartmentStaff[]);
      setLoading(false);
    })();
  }, []);

  const canManage = (departmentId: number | undefined | null) =>
    !!me && (me.is_admin ||
      memberships.some((m) => m.department_id === departmentId && m.role === "secretary"));

  return { me, memberships, loading, canManage, isAdmin: !!me?.is_admin };
}
