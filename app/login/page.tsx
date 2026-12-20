"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import PasswordInput from "@/components/PasswordInput";
import { IDLE_TIMEOUT_MINUTES, loginIdToEmail, markActivity } from "@/lib/auth";
import InstallButton from "@/components/InstallButton";

export default function LoginPage() {
  const router = useRouter();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("reason") === "idle") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소의 안내 문구 표시
      setNotice(`${IDLE_TIMEOUT_MINUTES}분 동안 사용하지 않아 자동으로 로그아웃되었습니다.`);
    }
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      setError("서버 설정 오류: Supabase 환경변수가 없습니다. Vercel 환경변수를 확인한 뒤 다시 배포(Redeploy)해 주세요.");
      return;
    }
    setBusy(true);
    let error: { message: string; code?: string } | null = null;
    try {
      ({ error } = await createClient().auth.signInWithPassword({
        email: loginIdToEmail(loginId),
        password,
      }));
    } catch (e) {
      error = { message: e instanceof Error ? e.message : String(e) };
    }
    setBusy(false);
    if (error) {
      setError(loginErrorMessage(error));
      // 입력한 비밀번호는 그대로 두고, 고치기 쉽게 비밀번호 칸으로 이동
      passwordRef.current?.focus();
      return;
    }
    markActivity(); // 자동 로그아웃 타이머 시작
    router.replace("/");
  }

  return (
    <main className="login">
      <h1>선두교회 주일학교 출석 시스템</h1>
      <form onSubmit={onSubmit} className="card stack">
        <label>
          아이디
          <input
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            required
          />
        </label>
        <label>
          비밀번호
          <PasswordInput
            ref={passwordRef}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {notice && !error && <p className="notice">{notice}</p>}
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "로그인 중..." : "로그인"}
        </button>
      </form>
      <InstallButton />
    </main>
  );
}

/** 원인별 안내. 아이디 존재 여부는 드러내지 않는다. */
function loginErrorMessage(error: { message: string; code?: string }): string {
  const msg = error.message.toLowerCase();
  if (error.code === "invalid_credentials" || msg.includes("invalid login credentials")) {
    return "아이디 또는 비밀번호가 올바르지 않습니다.";
  }
  if (error.code === "email_not_confirmed" || msg.includes("not confirmed")) {
    return "아직 승인되지 않은 계정입니다. 관리자에게 문의해 주세요. (Supabase에서 사용자 확인 필요)";
  }
  if (msg.includes("api key") || msg.includes("apikey") || msg.includes("jwt")) {
    return "서버 설정 오류: Supabase 키가 올바르지 않습니다. Vercel 환경변수를 확인해 주세요.";
  }
  if (msg.includes("fetch") || msg.includes("network")) {
    return "서버에 연결할 수 없습니다. Supabase 주소(URL) 설정을 확인해 주세요.";
  }
  if (error.code === "over_request_rate_limit" || msg.includes("rate limit")) {
    return "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.";
  }
  return `로그인 중 오류가 발생했습니다: ${error.message}`;
}
