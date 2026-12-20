import type { Metadata, Viewport } from "next";
import "./globals.css";
import OpenInBrowser from "@/components/OpenInBrowser";

export const metadata: Metadata = {
  title: "선두교회 주일학교 출석 시스템",
  description: "출석과 달란트 관리",
};

export const viewport: Viewport = {
  themeColor: "#2f6fdb",
};

const INSTALL_CATCHER = // InstallButton.tsx 의 INSTALL_READY_EVENT 와 같은 이름
  "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__bip=e;" +
  "window.dispatchEvent(new Event('sundoo-install-ready'));});";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        {/* 브라우저의 '설치 가능' 알림을 화면이 뜨기 전에 받아 두었다가 '앱 설치' 버튼에서 사용 (고정된 문자열, 외부 입력 없음) */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CATCHER }} />
      </head>
      <body>
        <OpenInBrowser />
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
