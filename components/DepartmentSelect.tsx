"use client";

import Link from "next/link";
import type { Department } from "@/lib/types";

export default function DepartmentSelect({
  departments,
  selected,
  onChange,
  allSelected,
  onSelectAll,
}: {
  departments: Department[];
  selected: Department | null;
  onChange: (id: number) => void;
  /** 주면 맨 위에 '전체' 항목이 생김 */
  onSelectAll?: () => void;
  allSelected?: boolean;
}) {
  if (departments.length === 0) {
    return (
      <p className="notice">
        아직 부서가 없습니다. <Link href="/settings">설정</Link>에서 부서와 반을 먼저 만들어 주세요.
      </p>
    );
  }
  return (
    <label className="inline">
      부서
      <select value={allSelected ? "all" : (selected?.id ?? "")}
        onChange={(e) => (e.target.value === "all" ? onSelectAll?.() : onChange(Number(e.target.value)))}>
        {onSelectAll && <option value="all">전체</option>}
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}
