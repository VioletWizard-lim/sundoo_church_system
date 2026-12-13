import type { NextConfig } from "next";
import pkg from "./package.json" with { type: "json" };

// 화면 하단에 표시할 버전 정보 (빌드할 때 정해짐)
// - 버전: package.json 의 version
// - 커밋: Vercel 이 배포할 때 넣어주는 커밋 번호 앞 7자리
// - 배포일: 빌드한 날짜 (한국 시간)
const buildDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const commit = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7);

// 보안 헤더: 다른 사이트에 끼워 넣기(클릭재킹) 방지, MIME 스니핑 방지,
// 외부로 주소가 새는 것 방지, 불필요한 브라우저 기능 차단, HTTPS 강제
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    NEXT_PUBLIC_APP_COMMIT: commit,
    NEXT_PUBLIC_APP_BUILD_DATE: buildDate,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
