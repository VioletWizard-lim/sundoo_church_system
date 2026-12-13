/**
 * 로그인 아이디 <-> Supabase 이메일 변환.
 * Supabase 는 이메일로 로그인하므로 아이디 'kim' 을 'kim@sundoo.local' 로 바꿔 저장한다.
 * (실제로 메일이 발송되지 않는 내부용 주소)
 */
export const LOGIN_EMAIL_DOMAIN = "sundoo.local";

export const LOGIN_ID_PATTERN = /^[a-z0-9][a-z0-9_.-]{2,29}$/;
export const LOGIN_ID_RULE = "영문 소문자/숫자로 시작, 3~30자 (영문 소문자, 숫자, _ . - 사용 가능)";
export const PASSWORD_MIN_LENGTH = 10;

export function loginIdToEmail(loginId: string): string {
  return `${loginId.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;
}

export function validatePassword(pw: string): string | null {
  if (pw.length < PASSWORD_MIN_LENGTH) return `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`;
  if (pw.length > 72) return "비밀번호는 72자 이하여야 합니다.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "비밀번호에 영문과 숫자를 모두 포함해 주세요.";
  return null;
}
