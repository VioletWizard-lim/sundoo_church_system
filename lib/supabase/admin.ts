import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * 관리자 키(service role)로 동작하는 클라이언트. RLS 를 무시하므로
 * 반드시 서버에서, 호출자의 권한을 직접 확인한 뒤에만 사용한다.
 * 'server-only' 덕분에 브라우저 코드에서 import 하면 빌드가 실패한다.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY 가 설정되지 않았습니다.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
