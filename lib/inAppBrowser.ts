/**
 * 앱 안 브라우저(카카오톡, 네이버, 인스타그램 등) 판별과, 설치가 되는 브라우저로 여는 주소 만들기.
 * 앱 안 브라우저에서는 '홈 화면에 추가(앱 설치)'가 되지 않는다.
 */

export type InAppKind = "kakao" | "line" | "android" | "ios" | null;

const KNOWN_IN_APP = /NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|BAND\/|DaumApps|everytimeApp|Whale\/.*inapp|SamsungBrowser\/.*CrossApp/i;

export function isIOS(ua: string, touchPoints = 0) {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** 이미 홈 화면 앱으로 열려 있는가 */
export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** 지금 브라우저가 앱 안 브라우저인가, 어떤 종류인가 */
export function detectInApp(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): InAppKind {
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/\bLine\//i.test(ua)) return "line";
  const ios = isIOS(ua, touchPoints);
  if (KNOWN_IN_APP.test(ua)) return ios ? "ios" : "android";
  if (/Android/.test(ua) && /; wv\)/.test(ua)) return "android"; // 안드로이드 앱 안 웹뷰
  // 아이폰 앱 안 웹뷰는 'Safari' 표시가 없다 (크롬·엣지 등 아이폰용 브라우저는 있음)
  if (ios && !/Safari\//.test(ua)) return "ios";
  return null;
}

/** 설치가 되는 브라우저로 여는 주소. 만들 수 없으면 null */
export function externalUrl(kind: InAppKind, href: string): string | null {
  const url = new URL(href);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  switch (kind) {
    case "kakao":
      return `kakaotalk://web/openExternal?url=${encodeURIComponent(url.href)}`;
    case "line":
      url.searchParams.set("openExternalBrowser", "1");
      return url.href;
    case "android": // 크롬으로 열기
      return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.replace(":", "")};package=com.android.chrome;end`;
    case "ios": // 사파리로 열기 (iOS 17 이상)
      return `x-safari-${url.href}`;
    default:
      return null;
  }
}
