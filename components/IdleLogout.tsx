"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { IDLE_TIMEOUT_MINUTES, IDLE_WARNING_SECONDS, LAST_ACTIVITY_KEY, markActivity } from "@/lib/auth";

const TIMEOUT_MS = IDLE_TIMEOUT_MINUTES * 60 * 1000;
const CHECK_EVERY_MS = 5_000;
const WRITE_THROTTLE_MS = 10_000;

/**
 * 일정 시간 조작이 없으면 자동 로그아웃.
 * - 마지막 활동 시각을 localStorage 에 저장해 여러 탭이 함께 판단한다.
 * - 브라우저를 닫았다가 나중에 다시 열어도, 시간이 지났으면 바로 로그아웃된다.
 * - 로그아웃 1분 전에 경고를 띄운다.
 */
export default function IdleLogout() {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastWrite = useRef(0);
  const loggingOut = useRef(false);

  useEffect(() => {
    const lastActivity = () => Number(localStorage.getItem(LAST_ACTIVITY_KEY) ?? 0);

    async function logout() {
      if (loggingOut.current) return;
      loggingOut.current = true;
      localStorage.removeItem(LAST_ACTIVITY_KEY);
      await createClient().auth.signOut();
      window.location.replace("/login?reason=idle");
    }

    function check() {
      const last = lastActivity();
      const remaining = last ? TIMEOUT_MS - (Date.now() - last) : 0;
      if (remaining <= 0) return logout();
      setSecondsLeft(remaining <= IDLE_WARNING_SECONDS * 1000 ? Math.ceil(remaining / 1000) : null);
    }

    function onActivity() {
      const now = Date.now();
      if (now - lastWrite.current < WRITE_THROTTLE_MS) return;
      // 경고가 뜬 뒤에는 '계속 사용' 버튼으로만 연장 (마우스가 스치기만 해도 연장되지 않게)
      if (lastActivity() && TIMEOUT_MS - (now - lastActivity()) <= IDLE_WARNING_SECONDS * 1000) return;
      lastWrite.current = now;
      markActivity();
    }

    check(); // 처음 열었을 때 이미 시간이 지났으면 바로 로그아웃
    const events = ["mousedown", "keydown", "touchstart", "scroll", "mousemove"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  if (secondsLeft == null) return null;
  return (
    <div className="idle-warning" role="alertdialog" aria-live="assertive">
      <p>
        오랫동안 사용하지 않아 <strong>{secondsLeft}초 후</strong> 자동으로 로그아웃됩니다.
        <br />
        저장하지 않은 내용이 있으면 먼저 저장해 주세요.
      </p>
      <button onClick={() => { markActivity(); setSecondsLeft(null); }}>계속 사용</button>
    </div>
  );
}
