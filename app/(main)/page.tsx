"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useDepartments } from "@/lib/useDepartments";
import { useMe } from "@/lib/useMe";
import { addWeeks, lastSunday, sundayLabel } from "@/lib/date";
import { ROLE_LABEL, type Department } from "@/lib/types";
import { isLongAbsent, loadAbsences } from "@/lib/absence";
import DepartmentSelect from "@/components/DepartmentSelect";
import PrintButton from "@/components/PrintButton";
import ClassBoard from "@/components/ClassBoard";
import AbsenceReasonsCard from "@/components/AbsenceReasonsCard";

const WEEKS = 4; // 최근 몇 주를 보여줄지 (한 달)

interface CountRow { department_id: number; date: string; class_name: string; present_count: number }
interface Week { present: number; members: number; visitors: number; entered: boolean; held: boolean }

/**
 * 홈: 출석 현황
 * - 관리자: 모든 부서 + 전체 합계
 * - 교역자/서기/교사: 담당 부서만 (DB 권한 규칙이 담당 부서 데이터만 돌려줌)
 */
export default function HomePage() {
  const router = useRouter();
  const deps = useDepartments();
  const { me, memberships, isAdmin, isOverseer, canManage, isPastorOf, loading: meLoading } = useMe();
  // 관리자·교육목사: 전체 부서 현황을 본다
  const seesAll = isAdmin || isOverseer;
  const [boardDeptId, setBoardDeptId] = useState<number | null>(null); // 반별 현황에서 보는 부서
  const [printOpen, setPrintOpen] = useState(false); // 인쇄 방법 고르기 창
  const [boardReady, setBoardReady] = useState<number | null>(null); // 반별 현황을 다 불러온 부서
  const supabase = useMemo(() => createClient(), []);

  const [sundays, setSundays] = useState<string[]>([]); // 최신순
  const [enrolled, setEnrolled] = useState<Map<number, number>>(new Map());
  const [counts, setCounts] = useState<CountRow[]>([]);
  const [services, setServices] = useState<{ department_id: number; date: string; is_held: boolean }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (deps.loading) return;
    const latest = lastSunday();
    const weeks = Array.from({ length: WEEKS }, (_, i) => addWeeks(latest, -i));
    const ids = deps.departments.map((d) => d.id);
    (async () => {
      if (ids.length === 0) { setSundays(weeks); setLoaded(true); return; }
      const from = weeks.at(-1)!;
      const [st, ca, sv] = await Promise.all([
        supabase.from("students").select("department_id").in("department_id", ids)
          .eq("is_active", true).eq("member_type", "member"),
        supabase.from("class_attendance").select("department_id, date, class_name, present_count")
          .in("department_id", ids).gte("date", from).lte("date", latest),
        supabase.from("services").select("department_id, date, is_held")
          .in("department_id", ids).gte("date", from).lte("date", latest),
      ]);
      const err = st.error ?? ca.error ?? sv.error;
      if (err) setError(err.message);
      const m = new Map<number, number>();
      for (const s of st.data ?? []) m.set(s.department_id, (m.get(s.department_id) ?? 0) + 1);
      // 재적에서 장기 결석자 제외 (계산에 실패하면 그대로)
      try {
        const abs = await loadAbsences(supabase, ids, latest);
        for (const a of abs.values()) {
          if (isLongAbsent(a) && a.departmentId != null) m.set(a.departmentId, Math.max(0, (m.get(a.departmentId) ?? 0) - 1));
        }
      } catch { /* 장기 결석 계산 실패 시 전체 재적 사용 */ }
      setEnrolled(m);
      setCounts((ca.data ?? []) as CountRow[]);
      setServices(sv.data ?? []);
      setSundays(weeks);
      setLoaded(true);
    })();
  }, [deps.loading, deps.departments, supabase]);

  function week(departmentId: number | null, date: string): Week {
    const inDept = (r: { department_id: number }) => departmentId == null || r.department_id === departmentId;
    const rows = counts.filter((c) => inDept(c) && c.date === date);
    const visitors = rows.filter((r) => r.class_name === "새친구/방문자").reduce((a, r) => a + r.present_count, 0);
    const present = rows.reduce((a, r) => a + r.present_count, 0);
    const svs = services.filter((s) => inDept(s) && s.date === date);
    return {
      present,
      visitors,
      members: present - visitors,
      entered: svs.length > 0,
      held: svs.length === 0 || svs.some((s) => s.is_held),
    };
  }

  function openAttendance(d: Department) {
    deps.setSelectedId(d.id);
    router.push("/attendance");
  }

  if (meLoading || deps.loading || !loaded) return <p>불러오는 중...</p>;
  if (!me) return <p className="notice">이 계정에는 아직 권한이 없습니다. 관리자에게 문의해 주세요.</p>;
  if (error) return <p className="error">출석 현황을 불러오지 못했습니다: {error}</p>;

  const latest = sundays[0];
  const prev = sundays[1];
  const roleOf = (id: number) => {
    const m = memberships.find((x) => x.department_id === id);
    return m ? ROLE_LABEL[m.role] : null;
  };
  const totalEnrolled = [...enrolled.values()].reduce((a, n) => a + n, 0);
  // 반별 출석 현황을 볼 부서: 담당 부서(관리자·교역자·서기), 교육목사는 모든 부서
  const managed = deps.departments.filter((d) => canManage(d.id) || isOverseer);
  const boardDept = managed.find((d) => d.id === boardDeptId) ?? managed.find((d) => d.id === deps.selected?.id) ?? managed[0];

  return (
    <>
      <div className="toolbar">
        <h1>출석 현황</h1>
        <span className="muted">{sundayLabel(latest)} 기준 · {seesAll ? "전체 부서" : "담당 부서"}</span>
        {managed.length > 0 && boardDept
          ? <button type="button" className="secondary print-btn" onClick={() => setPrintOpen(true)}>🖨 인쇄</button>
          : <PrintButton />}
      </div>

      {deps.departments.length === 0 && (
        <p className="notice">담당 부서가 없습니다. {isAdmin ? "설정 → 부서 관리에서 부서를 만들어 주세요." : "관리자에게 문의해 주세요."}</p>
      )}

      {printOpen && boardDept && (
        <PrintChooser departments={managed} board={boardDept} ready={boardReady === boardDept.id}
          onBoardChange={(id) => setBoardDeptId(id)} onClose={() => setPrintOpen(false)} />
      )}

      <div className="print-summary">
      {seesAll && deps.departments.length > 1 && (
        <StatCard title="전체" subtitle={`${deps.departments.length}개 부서`}
          enrolled={totalEnrolled} now={week(null, latest)} before={week(null, prev)} highlight
          progress={{
            done: deps.departments.filter((d) => { const w = week(d.id, latest); return w.entered || !w.held; }).length,
            total: deps.departments.length,
          }} />
      )}

      <div className="dash-grid">
        {deps.departments.map((d) => (
          <StatCard key={d.id} title={d.name} subtitle={roleOf(d.id) ? `내 역할: ${roleOf(d.id)}` : undefined}
            enrolled={enrolled.get(d.id) ?? 0} now={week(d.id, latest)} before={week(d.id, prev)}
            onClick={() => openAttendance(d)} />
        ))}
      </div>
      </div>

      {/* 관리자·교역자·서기: 담당 부서의 반별 출석 현황 */}
      {managed.length > 0 && boardDept && (
        <div className="print-board">
          {managed.length > 1 && (
            <div className="toolbar no-print">
              <strong>반별 출석 현황</strong>
              <DepartmentSelect departments={managed} selected={boardDept} onChange={setBoardDeptId} />
            </div>
          )}
          <ClassBoard key={boardDept.id} department={boardDept} latest={latest} onLoaded={setBoardReady} />
          {/* 결석 사유: 교역자만 (개인 정보라 인쇄에서는 뺌) */}
          {isPastorOf(boardDept.id) && (
            <div className="no-print"><AbsenceReasonsCard key={`r${boardDept.id}`} department={boardDept} latest={latest} /></div>
          )}
        </div>
      )}

      {deps.departments.length > 0 && (
        <section className="card print-all">
          <h2>최근 {WEEKS}주 출석 인원</h2>
          <div className="table-wrap">
            <table className="headcount">
              <thead>
                <tr>
                  <th>부서</th><th>재적</th>
                  {[...sundays].reverse().map((s) => (
                    <th key={s} title={sundayLabel(s)}>{Number(s.slice(5, 7))}/{Number(s.slice(8))}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {deps.departments.map((d) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    <td className="num">{enrolled.get(d.id) ?? 0}</td>
                    {[...sundays].reverse().map((s) => {
                      const w = week(d.id, s);
                      return <td key={s} className="num">{!w.held ? "쉼" : w.entered ? w.present : <span className="muted">-</span>}</td>;
                    })}
                  </tr>
                ))}
                {seesAll && deps.departments.length > 1 && (
                  <tr className="total">
                    <td>전체</td>
                    <td className="num">{totalEnrolled}</td>
                    {[...sundays].reverse().map((s) => <td key={s} className="num">{week(null, s).present}</td>)}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small">- 는 아직 출석을 입력하지 않은 주, 쉼은 모임이 없던 주입니다. 출석 인원에는 새친구/방문자가 포함됩니다.</p>
        </section>
      )}
    </>
  );
}

function StatCard({
  title, subtitle, enrolled, now, before, onClick, highlight, progress,
}: {
  title: string;
  subtitle?: string;
  enrolled: number;
  now: Week;
  before: Week;
  onClick?: () => void;
  highlight?: boolean;
  progress?: { done: number; total: number }; // 전체 카드: 입력을 마친 부서 수
}) {
  const rate = enrolled ? Math.round((now.members / enrolled) * 100) : 0;
  const diff = now.present - before.present;
  const body = (
    <>
      <div className="dash-head">
        <strong>{title}</strong>
        {subtitle && <span className="muted small">{subtitle}</span>}
      </div>
      {!now.held ? (
        <p className="muted">이번 주는 모임 없음</p>
      ) : !now.entered ? (
        <>
          <p><span className="badge required">미입력</span></p>
          <div className="small muted">재적 {enrolled}명 · 이번 주 출석 입력 전</div>
        </>
      ) : (
        <>
          <div className="dash-big">{now.present}<small>명 출석</small></div>
          <div className="small">
            재적 출석 {now.members}/{enrolled}명 ({rate}%) · 새친구 {now.visitors}명
          </div>
          {before.entered && (
            <div className={`small ${diff > 0 ? "success" : diff < 0 ? "error" : "muted"}`}>
              지난주 대비 {diff > 0 ? `▲ ${diff}` : diff < 0 ? `▼ ${-diff}` : "변동 없음"}
            </div>
          )}
        </>
      )}
      {progress && (
        <div className="small muted">
          출석 입력 완료 {progress.done}/{progress.total}개 부서
        </div>
      )}
    </>
  );
  return onClick ? (
    <button type="button" className={`card dash-card${highlight ? " highlight" : ""}`} onClick={onClick}
      title="눌러서 출석 체크로 이동">{body}</button>
  ) : (
    <div className={`card dash-card${highlight ? " highlight" : ""}`}>{body}</div>
  );
}

/**
 * 홈 인쇄 방법 고르기
 * 1. 반별 출석 현황: 부서를 골라 그 부서의 반별 출석만 인쇄
 * 2. 전체 부서 한 달 출석 현황: '최근 4주 출석 인원' 표만 인쇄
 */
function PrintChooser({ departments, board, ready, onBoardChange, onClose }: {
  departments: Department[]; board: Department; ready: boolean;
  onBoardChange: (id: number) => void; onClose: () => void;
}) {
  const [mode, setMode] = useState<"board" | "all">("board");

  function print() {
    document.body.dataset.print = mode; // globals.css 의 @media print 가 이 값으로 고른 부분만 인쇄
    const done = () => { delete document.body.dataset.print; window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    onClose();
    // 창이 닫힌 화면으로 바뀐 뒤 인쇄
    setTimeout(() => window.print(), 50);
  }

  return (
    <div className="install-overlay no-print" role="dialog" aria-modal="true" aria-labelledby="print-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card install-help print-chooser">
        <h2 id="print-title">무엇을 인쇄할까요?</h2>
        <label className="print-option">
          <input type="radio" name="print-mode" checked={mode === "board"} onChange={() => setMode("board")} />
          <span>
            <strong>1. 반별 출석 현황</strong>
            <span className="muted small">고른 부서의 반별 최근 8주 출석 (장기 결석자 목록은 빠짐)</span>
          </span>
        </label>
        {mode === "board" && (
          <div className="print-dept">
            <DepartmentSelect departments={departments} selected={board} onChange={onBoardChange} />
            {!ready && <span className="muted small">불러오는 중...</span>}
          </div>
        )}
        <label className="print-option">
          <input type="radio" name="print-mode" checked={mode === "all"} onChange={() => setMode("all")} />
          <span>
            <strong>2. 전체 부서 한 달 출석 현황</strong>
            <span className="muted small">부서별 최근 {WEEKS}주 출석 인원 표</span>
          </span>
        </label>
        <div className="actions">
          <button onClick={print} disabled={mode === "board" && !ready}>🖨 인쇄</button>
          <button className="secondary" onClick={onClose}>취소</button>
        </div>
      </div>
    </div>
  );
}
