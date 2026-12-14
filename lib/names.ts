import type { ClassRow, Student } from "@/lib/types";

/**
 * 동명이인 구분용 표시 이름.
 * 같은 이름이 둘 이상이면 '김민준 (1반, 2015-03-02)' 처럼 반과 생년월일을 붙인다.
 * 그래도 같으면 '(동명이인 2)' 처럼 번호를 붙인다.
 */
export function studentLabels(
  students: Pick<Student, "id" | "name" | "class_id" | "birth_date" | "member_type">[],
  classes: Pick<ClassRow, "id" | "name">[],
): Map<number, string> {
  const byName = new Map<string, typeof students>();
  for (const s of students) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);

  const labels = new Map<number, string>();
  for (const [name, group] of byName) {
    if (group.length === 1) {
      labels.set(group[0].id, name);
      continue;
    }
    const used = new Map<string, number>();
    for (const s of [...group].sort((a, b) => a.id - b.id)) {
      const parts = [
        s.member_type === "visitor" ? "새친구" : (classes.find((c) => c.id === s.class_id)?.name ?? "반 미배정"),
        s.birth_date ?? "",
      ].filter(Boolean);
      let extra = parts.join(", ");
      const n = (used.get(extra) ?? 0) + 1;
      used.set(extra, n);
      if (n > 1) extra += ` · 동명이인 ${n}`;
      labels.set(s.id, `${name} (${extra})`);
    }
  }
  return labels;
}
