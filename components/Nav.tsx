"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LAST_ACTIVITY_KEY, NAME_CHANGED_EVENT } from "@/lib/auth";
import { useMe } from "@/lib/useMe";
import InstallButton from "@/components/InstallButton";

/** 메뉴 아이콘 (휴대폰 아래쪽 탭에서 글자 위에 보임) */
const ICON_PATHS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  check: "M4 4h16v16H4zM8 12l3 3 5-6",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.9.7 3.1 2.4 3.5 5.2",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  gear: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-1.7 1l-.3 2h-4l-.3-2a7 7 0 0 1-1.7-1l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-3l-1.6-1.2 2-3.4 1.9.7a7 7 0 0 1 1.7-1l.3-2h4l.3 2a7 7 0 0 1 1.7 1l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 3z",
};

function Icon({ name }: { name: string }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

const LINKS = [
  { href: "/", label: "홈", icon: "home" },
  { href: "/attendance", label: "출석 체크", icon: "check" },
  { href: "/students", label: "학생 명부", icon: "people" },
  { href: "/stats", label: "출석 인원", icon: "chart" },
  { href: "/settings", label: "설정", icon: "gear" },
];

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const { me } = useMe();
  const [name, setName] = useState<string | null>(null);

  // 설정에서 이름을 바꾸면 새로고침 없이 바로 반영
  useEffect(() => {
    const onChange = (e: Event) => setName((e as CustomEvent<string>).detail);
    window.addEventListener(NAME_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(NAME_CHANGED_EVENT, onChange);
  }, []);
  const shownName = name ?? me?.name;

  async function logout() {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  // PC: 한 줄 메뉴 / 휴대폰: 위쪽에는 이름·로그아웃, 메뉴는 아래쪽 고정 탭 (globals.css)
  return (
    <nav className="nav">
      <Link href="/" className="brand" title="처음 화면으로">
        <span className="brand-full">선두교회 주일학교 출석 시스템</span>
        <span className="brand-short">선두 출석</span>
      </Link>
      <div className="nav-links">
        {LINKS.map((l) => {
          const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          return (
            <Link key={l.href} href={l.href} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
              <Icon name={l.icon} />
              <span>{l.label}</span>
            </Link>
          );
        })}
      </div>
      <div className="nav-user">
        <InstallButton />
        {shownName && (
          <Link href="/settings?tab=me" className="me" title="내 정보 수정">
            {shownName} 님
          </Link>
        )}
        <button className="link logout" onClick={logout}>
          로그아웃
        </button>
      </div>
    </nav>
  );
}
