"use client";

import { useEffect, useState } from "react";

/**
 * '앱 설치' 버튼
 * - 안드로이드 크롬·삼성 인터넷: 누르면 브라우저의 설치 창이 바로 뜬다 (beforeinstallprompt)
 * - 아이폰·아이패드: 애플이 버튼으로 설치하는 것을 막아 두어서, 누르면 추가 방법을 보여 준다
 * - 카카오톡 안 브라우저: 설치가 안 되므로 기본 브라우저로 여는 버튼을 보여 준다
 * - 이미 앱으로 열었거나 설치할 수 없는 브라우저면 버튼을 숨긴다
 *
 * 설치 이벤트는 화면이 뜨기 전에 올 수 있어서 layout.tsx 의 짧은 스크립트가 먼저 받아 window.__bip 에 둔다.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window { __bip?: InstallPromptEvent | null }
}

export const INSTALL_READY_EVENT = "sundoo-install-ready";

type Mode = "prompt" | "ios" | "kakao" | "inapp" | null;

function detect(): Mode {
  if (typeof window === "undefined") return null;
  const standalone = window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return null;
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua)) return "inapp";
  if (window.__bip) return "prompt";
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return "ios";
  return null;
}

export default function InstallButton({ className = "secondary" }: { className?: string }) {
  const [mode, setMode] = useState<Mode>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const update = () => setMode(detect());
    update();
    const installed = () => { window.__bip = null; setMode(null); setHelp(false); };
    window.addEventListener(INSTALL_READY_EVENT, update);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener(INSTALL_READY_EVENT, update);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  if (!mode) return null;

  async function onClick() {
    if (mode === "prompt" && window.__bip) {
      const ev = window.__bip;
      window.__bip = null; // 설치 창은 한 번만 띄울 수 있다
      await ev.prompt();
      const { outcome } = await ev.userChoice;
      if (outcome === "accepted") setMode(null);
      else setMode(detect());
      return;
    }
    setHelp(true);
  }

  return (
    <>
      <button type="button" className={`install-btn ${className}`} onClick={onClick} title="휴대폰 홈 화면에 앱처럼 추가">
        📲 앱 설치
      </button>
      {help && (
        <div className="install-overlay" role="dialog" aria-modal="true" aria-label="앱 설치 방법" onClick={() => setHelp(false)}>
          <div className="card install-help" onClick={(e) => e.stopPropagation()}>
            <div className="card-head">
              <h2>앱 설치</h2>
              <button type="button" className="close-x" onClick={() => setHelp(false)} aria-label="닫기" title="닫기">×</button>
            </div>
            {mode === "ios" && (
              <>
                <p>아이폰은 버튼 하나로 설치할 수 없어서, 아래 순서대로 한 번만 추가해 주세요.</p>
                <ol>
                  <li><strong>사파리</strong>로 이 화면을 엽니다.</li>
                  <li>아래쪽(아이패드는 위쪽) <strong>공유 버튼</strong>을 누릅니다. <span className="install-icon" aria-hidden>⬆︎</span> (네모 위로 화살표)</li>
                  <li>목록을 올려 <strong>홈 화면에 추가</strong>를 누릅니다.</li>
                  <li>오른쪽 위 <strong>추가</strong>를 누르면 홈 화면에 아이콘이 생깁니다.</li>
                </ol>
              </>
            )}
            {mode === "kakao" && (
              <>
                <p>카카오톡 안에서는 설치할 수 없습니다. 아래 버튼으로 휴대폰 기본 브라우저에서 연 뒤 다시 <strong>앱 설치</strong>를 눌러 주세요.</p>
                <a className="button" href={`kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`}>
                  기본 브라우저로 열기
                </a>
              </>
            )}
            {mode === "inapp" && (
              <p>이 앱 안의 브라우저에서는 설치할 수 없습니다. 오른쪽 위(또는 아래) 메뉴에서 <strong>다른 브라우저로 열기</strong>를 누른 뒤
                다시 <strong>앱 설치</strong>를 눌러 주세요.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
