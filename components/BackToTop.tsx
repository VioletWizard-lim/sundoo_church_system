"use client";

import { useEffect, useState } from "react";

/** 화면을 아래로 내렸을 때 오른쪽 아래에 나타나는 '맨 위로' 버튼 */
export default function BackToTop() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 400);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!show) return null;
  return (
    <button className="back-to-top" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="맨 위로" title="맨 위로">
      ↑<span>맨 위로</span>
    </button>
  );
}
