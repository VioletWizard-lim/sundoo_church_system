"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LAST_ACTIVITY_KEY } from "@/lib/auth";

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
      <button className="link logout" onClick={logout}>
        로그아웃
      </button>
    </nav>
  );
}
