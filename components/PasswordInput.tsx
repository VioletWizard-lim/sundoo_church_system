"use client";

import { useState } from "react";

type Props = Omit<React.ComponentProps<"input">, "type">; // ref 도 그대로 전달 (React 19)

/**
 * 비밀번호 입력칸 + 눈 버튼(보기/숨기기) + Caps Lock 안내.
 * 보기 상태는 칸마다 따로이고, 화면을 떠나면 다시 숨김으로 돌아간다.
 */
export default function PasswordInput({ className, ...props }: Props) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const checkCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  return (
    <span className="password-field">
      <span className="password-wrap">
        <input
          {...props}
          type={show ? "text" : "password"}
          className={className}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onKeyDown={(e) => { checkCaps(e); props.onKeyDown?.(e); }}
          onKeyUp={(e) => { checkCaps(e); props.onKeyUp?.(e); }}
          onBlur={(e) => { setCaps(false); props.onBlur?.(e); }}
        />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "비밀번호 숨기기" : "비밀번호 보기"}
          aria-pressed={show}
          title={show ? "비밀번호 숨기기" : "비밀번호 보기"}
          tabIndex={-1}
        >
          {show ? (
            // 눈 감기 (빗금)
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
              <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
          ) : (
            // 눈 뜨기
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </span>
      {caps && <span className="caps-warning">Caps Lock이 켜져 있습니다</span>}
    </span>
  );
}
