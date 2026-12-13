"use client";

import Link from "next/link";
import type { Department } from "@/lib/types";

export default function DepartmentSelect({
  departments,
  selected,
  onChange,
}: {
  departments: Department[];
  selected: Department | null;
  onChange: (id: number) => void;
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
      <select value={selected?.id ?? ""} onChange={(e) => onChange(Number(e.target.value))}>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}
