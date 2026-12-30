export type AppRole = 'owner' | 'manager';

export interface UserRecord {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  email_verified_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganisationRecord {
  id: string;
  name: string;
  slug: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MembershipRecord {
  id: string;
  user_id: string;
  organisation_id: string;
  role: AppRole;
  full_name: string;
  phone: string | null;
  invited_by: string | null;
  created_at: string;
}
