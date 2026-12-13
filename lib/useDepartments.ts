"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Department } from "@/lib/types";

const STORAGE_KEY = "selectedDepartmentId";

/** 부서 목록과 현재 선택된 부서 (브라우저에 선택 기억) */
export function useDepartments() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedId, setSelectedIdState] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("departments")
      .select("*")
      .order("sort_order")
      .order("id");
    const list = (data ?? []) as Department[];
    setDepartments(list);
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    setSelectedIdState((cur) => {
      const want = cur ?? saved;
      return list.some((d) => d.id === want) ? want : (list[0]?.id ?? null);
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 데이터 로드
    reload();
  }, [reload]);

  const setSelectedId = (id: number) => {
    localStorage.setItem(STORAGE_KEY, String(id));
    setSelectedIdState(id);
  };

  const selected = departments.find((d) => d.id === selectedId) ?? null;
  return { departments, selected, setSelectedId, loading, reload };
}
