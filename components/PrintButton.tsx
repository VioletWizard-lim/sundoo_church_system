"use client";

/** 지금 화면을 인쇄 (메뉴·버튼은 인쇄할 때 숨겨짐: globals.css 의 @media print) */
export default function PrintButton({ label = "인쇄" }: { label?: string }) {
  return (
    <button type="button" className="secondary no-print print-btn" onClick={() => window.print()}
      title="지금 화면을 인쇄하거나 PDF로 저장합니다">
      🖨 {label}
    </button>
  );
}
