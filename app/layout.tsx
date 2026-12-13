import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "순두 교회학교",
  description: "출석과 달란트 관리",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
