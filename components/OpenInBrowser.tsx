"use client";

import { useEffect, useState } from "react";
import { detectInApp, externalUrl, isStandalone, type InAppKind } from "@/lib/inAppBrowser";

/**
 * 앱 안 브라우저(카카오톡 등)로 열면 앱 설치가 되는 브라우저로 자동으로 옮긴다.
 * - 카카오톡: 기본 브라우저 / 라인: 외부 브라우저 / 안드로이드 다른 앱: 크롬 / 아이폰 다른 앱: 사파리(iOS 17 이상)
 * - 자동으로 옮기는 것은 한 번만 시도한다 (실패해도 계속 반복되지 않게)
 * - 옮기지 못했거나 앱 안에 남아 있으면 아래쪽에 안내와 '브라우저로 열기' 버튼을 보여 준다
 */

const TRIED_KEY = "sundoo-open-external-tried";

export default function OpenInBrowser() {
  const [kind, setKind] = useState<InAppKind>(null);
  const [link, setLink] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    const k = detectInApp();
    if (!k) return;
    const target = externalUrl(k, location.href);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 정보는 화면이 뜬 뒤에만 알 수 있음
    setKind(k);
    setLink(target);
    if (!target) return;
    let tried = false;
    try { tried = sessionStorage.getItem(TRIED_KEY) === "1"; sessionStorage.setItem(TRIED_KEY, "1"); } catch { /* 저장 불가면 매번 시도 */ }
    if (!tried) location.href = target;
  }, []);

  if (!kind || hidden) return null;

  const where = kind === "ios" ? "사파리" : kind === "android" ? "크롬" : "휴대폰 기본 브라우저";
  return (
    <div className="open-external" role="status">
      <p>
        이 화면(앱 안 브라우저)에서는 <strong>앱 설치</strong>가 되지 않습니다.
        {link ? <> {where}로 열어 주세요.</> : <> 오른쪽 위 메뉴에서 <strong>다른 브라우저로 열기</strong>를 눌러 주세요.</>}
      </p>
      {kind === "ios" && (
        <p className="small">버튼이 안 되면 오른쪽 아래(또는 위) <strong>⋯</strong> 메뉴에서 <strong>Safari로 열기</strong>를 누르세요.</p>
      )}
      <div className="actions">
        {link && <a className="button" href={link}>{where}로 열기</a>}
        <button type="button" className="secondary" onClick={() => setHidden(true)}>그냥 쓰기</button>
      </div>
    </div>
  );
}
