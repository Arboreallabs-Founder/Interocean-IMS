import type { Permission } from './permissions';

export const PROCESSES = ['purchase', 'order', 'dispatch', 'receipt', 'delivery'] as const;
export type Process = (typeof PROCESSES)[number];

/** Types an admin can pick for their own field. Built-in fields also use "reference". */
export const CUSTOM_FIELD_TYPES = ['text', 'number', 'weight', 'money', 'date', 'choice', 'photo'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const REQUIREMENTS = ['required', 'optional', 'off'] as const;
export type Requirement = (typeof REQUIREMENTS)[number];

export const FIELD_COLUMNS =
  'id, process, key, label, field_type, requirement, ai_hint, choices, applies_when, is_system, is_locked, position';

export interface EntryField {
  id: string;
  process: Process;
  key: string;
  label: string;
  field_type: CustomFieldType | 'reference';
  requirement: Requirement;
  ai_hint: string | null;
  choices: string[];
  applies_when: 'always' | 'to_warehouse' | 'to_client';
  is_system: boolean;
  is_locked: boolean;
  position: number;
}

export const LISTS = ['locations', 'grades', 'clients', 'suppliers'] as const;
export type ListName = (typeof LISTS)[number];

/** A row from any of the four lists; which optional values exist depends on the list. */
export interface ListItem {
  id: string;
  name: string;
  is_active: boolean;
  kind?: 'port' | 'warehouse';
  phone?: string | null;
  address?: string | null;
  gstin?: string | null;
  notes?: string | null;
}

export interface StaffMember {
  id: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  has_login: boolean;
  email: string | null;
  is_admin: boolean;
  is_owner: boolean;
  all_locations: boolean;
  location_ids: string[];
  permissions: Permission[];
}

export interface ImsSettings {
  weight_tolerance_pct: number;
  approval_reminder_hours: number;
  draft_days: number;
}

export interface ProcessSetting {
  process: Process;
  required_approvals: number;
  approvers: number;
}
