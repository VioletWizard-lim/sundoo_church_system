"use client";

import { NAME_CHANGED_EVENT } from "@/lib/auth";
import type { Staff } from "@/lib/types";

/**
 * 관리자가 표에서 '자기 자신'을 수정한 뒤 화면 정리.
 * - 아이디가 바뀌었으면 화면 전체를 새로 불러온다 (내 계정 정보가 옛 아이디로 남지 않게). true 반환
 * - 이름만 바뀌었으면 상단 메뉴의 이름을 갱신한다. false 반환
 */
export function afterSelfEdit(me: Staff, edit: { name: string; loginId: string }): boolean {
  if (edit.loginId.trim().toLowerCase() !== me.login_id) {
    alert("아이디를 바꿨습니다. 다음 로그인부터 새 아이디를 사용해 주세요.");
    window.location.reload();
    return true;
  }
  window.dispatchEvent(new CustomEvent(NAME_CHANGED_EVENT, { detail: edit.name.trim() }));
  return false;
}
