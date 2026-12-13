import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "선두교회 주일학교 출석 시스템",
  description: "출석과 달란트 관리",
};

export const viewport: Viewport = {
  themeColor: "#2f6fdb",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        {children}
        <footer className="app-footer">
          선두교회 주일학교 출석 시스템 · 제작: 임재성 · v{process.env.NEXT_PUBLIC_APP_VERSION}
          {process.env.NEXT_PUBLIC_APP_COMMIT && <> ({process.env.NEXT_PUBLIC_APP_COMMIT})</>}
          {" "}· {process.env.NEXT_PUBLIC_APP_BUILD_DATE} 배포
        </footer>
      </body>
    </html>
  );
}
