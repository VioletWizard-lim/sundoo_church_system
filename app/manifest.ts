import type { MetadataRoute } from "next";

// 휴대폰 '홈 화면에 추가' 시 앱처럼 보이게 하는 설정
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "선두교회 주일학교 출석 시스템",
    short_name: "선두 출석",
    description: "선두교회 주일학교 출석과 달란트 관리",
    start_url: "/attendance",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#2f6fdb",
    lang: "ko",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
