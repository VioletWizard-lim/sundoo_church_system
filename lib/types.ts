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

export type StaffRole = "secretary" | "teacher";

export interface Staff {
  user_id: string;
  login_id: string;
  name: string;
  is_admin: boolean;
}

export interface DepartmentStaff {
  department_id: number;
  user_id: string;
  role: StaffRole;
}

export const ROLE_LABEL: Record<StaffRole, string> = { secretary: "서기", teacher: "교사" };
