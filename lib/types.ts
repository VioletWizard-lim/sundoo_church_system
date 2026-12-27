export interface Department {
  id: number;
  name: string;
  uses_talent: boolean;
  default_talent: number;
  sort_order: number;
}

export interface ClassRow {
  id: number;
  department_id: number;
  name: string;
  teacher_name: string | null;
  teacher_user_id: string | null; // 담임 교사 계정 (교사는 이 반만 볼 수 있음)
  sort_order: number;
  is_active: boolean;
}

export type MemberType = "member" | "visitor";

export interface Student {
  id: number;
  department_id: number | null;
  class_id: number | null;
  member_type: MemberType;
  name: string;
  gender: "남" | "여" | null;
  birth_date: string | null;
  school: string | null;
  phone: string | null;
  parent_phone: string | null;
  address: string | null;
  registered_at: string;
  is_active: boolean;
}

export interface StudentSummary extends Student {
  department_name: string | null;
  uses_talent: boolean | null;
  class_name: string | null;
  total_talents: number | null;
  present_count: number;
  attendance_rate: number | null;
}

export interface Service {
  id: number;
  department_id: number;
  date: string;
  is_held: boolean;
  memo: string | null;
}

export type StaffRole = "pastor" | "secretary" | "teacher";

export interface Staff {
  user_id: string;
  login_id: string;
  name: string;
  is_admin: boolean;
  is_overseer?: boolean; // 교육목사: 모든 부서 보기 전용
}

export interface DepartmentStaff {
  department_id: number;
  user_id: string;
  role: StaffRole;
}

export const ROLE_LABEL: Record<StaffRole, string> = { pastor: "교역자", secretary: "서기", teacher: "교사" };

/** 역할 서열: 자기보다 낮은 역할의 계정만 만들고 관리할 수 있다 (관리자는 전부) */
export const ROLE_RANK: Record<StaffRole, number> = { pastor: 3, secretary: 2, teacher: 1 };

/** 주일별 결석 사유 (담임 작성, 담임·교역자만 열람) */
export interface AbsenceReason {
  id: number;
  student_id: number;
  service_id: number;
  reason: string;
  written_by: string;
  updated_at: string;
}

/** 학생 메모 (담임 작성, 담임·교역자만 열람) */
export interface StudentNote {
  id: number;
  student_id: number;
  note: string;
  written_by: string;
  created_at: string;
  updated_at: string;
}
