import { absenceText, absenceTitle, showAbsence, type Absence } from "@/lib/absence";

/** 장기 결석 / 연속 결석 배지 */
export default function AbsenceBadge({ a }: { a: Absence | undefined }) {
  if (!showAbsence(a)) return null;
  return (
    <span className={a.longAbsent ? "badge absent" : "badge absent-warn"} title={absenceTitle(a)}>
      {absenceText(a)}
    </span>
  );
}
