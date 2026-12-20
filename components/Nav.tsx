"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LAST_ACTIVITY_KEY, NAME_CHANGED_EVENT } from "@/lib/auth";
import { useMe } from "@/lib/useMe";
import InstallButton from "@/components/InstallButton";

const LINKS = [
  { href: "/", label: "홈" },
  { href: "/attendance", label: "출석 체크" },
  { href: "/students", label: "학생 명부" },
  { href: "/stats", label: "출석 인원" },
  { href: "/settings", label: "설정" },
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

  return (
    <nav className="nav">
      <Link href="/" className="brand" title="처음 화면으로">선두교회 주일학교 출석 시스템</Link>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={(l.href === "/" ? pathname === "/" : pathname.startsWith(l.href)) ? "active" : ""}>
          {l.label}
        </Link>
      ))}
      <InstallButton />
      {shownName && (
        <Link href="/settings?tab=me" className="me" title="내 정보 수정">
          {shownName} 님
        </Link>
      )}
      <button className="link logout" onClick={logout}>
        로그아웃
      </button>
    </nav>
  );
}
