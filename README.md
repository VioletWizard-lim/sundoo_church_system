# 선두 교회학교 관리 시스템

교회학교 학생 명부, 주일 출석, 달란트, 반별 출석 인원을 관리하는 웹앱입니다.

- 프론트엔드/서버: Next.js
- DB/로그인: Supabase (PostgreSQL)

## 역할과 권한

| 역할 | 볼 수 있는 부서 | 할 수 있는 일 |
|---|---|---|
| 관리자 | 전체 | 부서 생성·수정·삭제, 모든 계정 관리, 아래 전부 |
| 교역자 | 담당 부서 | 서기 권한 전부 + 서기·교사 계정 생성·비밀번호 재설정·삭제 |
| 서기 | 담당 부서 | 반·학생 추가·수정·삭제, 교사 계정 생성·비밀번호 재설정·삭제, 출석·달란트 입력 |
| 교사 | 담당 부서 | 출석·달란트 입력, 새친구 추가, 명부 조회 |

권한은 화면이 아니라 **DB(Row Level Security)와 서버**에서 검사하므로,
브라우저를 조작해도 다른 부서 데이터에 접근할 수 없습니다.

## 처음 설정

1. Supabase SQL Editor 에서 차례로 실행
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_department_permissions.sql`
   - `supabase/migrations/003_pastor_role.sql`
   - `supabase/migrations/004_table_grants.sql`
2. Supabase > Authentication > Sign In / Providers 에서 **Allow new users to sign up 끄기**
3. 첫 관리자 계정 만들기: `002_department_permissions.sql` 맨 아래 안내 참고
4. `.env.example` 을 `.env.local` 로 복사하고 값 채우기
5. 실행

```bash
npm install
npm run dev
```

## 보안 주의사항

- `SUPABASE_SERVICE_ROLE_KEY` 는 모든 권한을 가진 키입니다. 서버 환경변수로만 두고
  `NEXT_PUBLIC_` 을 붙이거나 Git 에 올리지 마세요. (`.env*` 는 `.gitignore` 에 포함)
- 계정은 관리자/서기가 웹앱 설정 화면에서 만들고, 초기 비밀번호는 본인에게 직접 전달합니다.
  첫 로그인 후 설정 > 내 계정에서 비밀번호를 바꾸도록 안내하세요.
- 학생 개인정보(미성년자)가 들어 있으므로 공용 PC에서는 반드시 로그아웃하세요.
