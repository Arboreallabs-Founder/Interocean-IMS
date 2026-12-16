// Request validation for the coal settings screens. Pure functions, so the
// rules can be tested without a server. `error` is a key under "Api.ims".

import { isUuid } from '@/lib/api/v1/pagination';
import { isPermission, type Permission } from './permissions';
import {
  CUSTOM_FIELD_TYPES,
  LISTS,
  PROCESSES,
  REQUIREMENTS,
  type CustomFieldType,
  type ImsSettings,
  type ListName,
  type Process,
  type Requirement,
} from './types';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
type Body = Record<string, unknown>;

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function asBody(value: unknown): Body | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Body) : null;
}

/**
 * Store numbers the way WhatsApp reports a sender: digits only, with the
 * country code. A bare 10-digit number is taken to be Indian.
 */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^[+\d\s().-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  const international = trimmed.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!international) {
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    if (digits.length === 10) digits = `91${digits}`;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

function requiredText(value: unknown, max: number): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  return text && text.length <= max ? text : null;
}

/** Empty becomes null; `undefined` means the value is not acceptable. */
function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (text.length > max) return undefined;
  return text || null;
}

export interface StaffInput {
  full_name: string;
  phone: string | null;
  is_active: boolean;
  is_admin: boolean;
  all_locations: boolean;
  location_ids: string[];
  permissions: Permission[];
}

export function parseStaff(body: Body): Result<StaffInput> {
  const full_name = requiredText(body.full_name, 200);
  if (!full_name) return fail('nameRequired');

  let phone: string | null = null;
  if (typeof body.phone === 'string' && body.phone.trim()) {
    phone = normalizePhone(body.phone);
    if (!phone) return fail('phoneInvalid');
  }

  const { is_active, is_admin, all_locations, location_ids, permissions } = body;
  if (
    typeof is_active !== 'boolean' ||
    typeof is_admin !== 'boolean' ||
    typeof all_locations !== 'boolean' ||
    !Array.isArray(location_ids) ||
    !location_ids.every((id) => typeof id === 'string' && isUuid(id)) ||
    !Array.isArray(permissions) ||
    !permissions.every(isPermission)
  ) {
    return fail('invalidRequest');
  }
  return {
    ok: true,
    value: {
      full_name,
      phone,
      is_active,
      is_admin,
      all_locations,
      location_ids: [...new Set(location_ids as string[])],
      permissions: [...new Set(permissions as Permission[])],
    },
  };
}

export function isListName(value: string): value is ListName {
  return (LISTS as readonly string[]).includes(value);
}

/**
 * Validate a create (`partial: false`) or an update (`partial: true`, where
 * only the properties present are changed).
 */
export function parseListItem(
  list: ListName,
  body: Body,
  partial: boolean,
): Result<Record<string, string | boolean | null>> {
  const out: Record<string, string | boolean | null> = {};
  const has = (key: string) => !partial || key in body;

  if (has('name')) {
    const name = requiredText(body.name, list === 'locations' || list === 'grades' ? 100 : 200);
    if (!name) return fail('nameRequired');
    out.name = name;
  }
  if ('is_active' in body) {
    if (typeof body.is_active !== 'boolean') return fail('invalidRequest');
    out.is_active = body.is_active;
  }
  if (list === 'locations') {
    if (has('kind')) {
      if (body.kind !== 'port' && body.kind !== 'warehouse') return fail('locationKindInvalid');
      out.kind = body.kind;
    }
    return { ok: true, value: out };
  }
  if (has('notes')) {
    const notes = optionalText(body.notes, 1000);
    if (notes === undefined) return fail('textTooLong');
    out.notes = notes;
  }
  if (list === 'grades') return { ok: true, value: out };

  if (has('phone')) {
    const phone = optionalText(body.phone, 30);
    if (phone === undefined) return fail('phoneInvalid');
    out.phone = phone;
  }
  if (has('address')) {
    const address = optionalText(body.address, 1000);
    if (address === undefined) return fail('textTooLong');
    out.address = address;
  }
  if (has('gstin')) {
    const gstin = optionalText(body.gstin, 30);
    const normalized = gstin ? gstin.replace(/\s/g, '').toUpperCase() : gstin;
    if (normalized === undefined || (normalized && !/^[0-9A-Z]{15}$/.test(normalized))) {
      return fail('gstinInvalid');
    }
    out.gstin = normalized;
  }
  return { ok: true, value: out };
}

function parseChoices(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const choices = value.map((c) => (typeof c === 'string' ? c.trim() : '')).filter(Boolean);
  const unique = [...new Set(choices)];
  return unique.length >= 1 && unique.length <= 50 && unique.every((c) => c.length <= 100)
    ? unique
    : null;
}

export interface NewField {
  process: Process;
  label: string;
  field_type: CustomFieldType;
  requirement: Requirement;
  ai_hint: string | null;
  choices: string[];
  price_kind: 'purchase' | 'sale' | null;
}

export function parseNewField(body: Body): Result<NewField> {
  const process = PROCESSES.find((p) => p === body.process);
  const field_type = CUSTOM_FIELD_TYPES.find((f) => f === body.field_type);
  const requirement = REQUIREMENTS.find((r) => r === body.requirement);
  if (!process || !field_type || !requirement) return fail('invalidRequest');
  const label = requiredText(body.label, 100);
  if (!label) return fail('nameRequired');
  const ai_hint = optionalText(body.ai_hint, 500);
  if (ai_hint === undefined) return fail('textTooLong');
  let choices: string[] = [];
  if (field_type === 'choice') {
    const parsed = parseChoices(body.choices);
    if (!parsed) return fail('choicesRequired');
    choices = parsed;
  }
  // Amounts are always covered by a price permission, so a custom amount
  // cannot reveal what the built-in price fields hide.
  const price_kind = field_type === 'money' ? (process === 'purchase' ? 'purchase' : 'sale') : null;
  return { ok: true, value: { process, label, field_type, requirement, ai_hint, choices, price_kind } };
}

export interface FieldUpdate {
  label?: string;
  requirement?: Requirement;
  ai_hint?: string | null;
  choices?: string[];
}

export function parseFieldUpdate(body: Body): Result<FieldUpdate> {
  const out: FieldUpdate = {};
  if ('label' in body) {
    const label = requiredText(body.label, 100);
    if (!label) return fail('nameRequired');
    out.label = label;
  }
  if ('requirement' in body) {
    const requirement = REQUIREMENTS.find((r) => r === body.requirement);
    if (!requirement) return fail('invalidRequest');
    out.requirement = requirement;
  }
  if ('ai_hint' in body) {
    const ai_hint = optionalText(body.ai_hint, 500);
    if (ai_hint === undefined) return fail('textTooLong');
    out.ai_hint = ai_hint;
  }
  if ('choices' in body) {
    const choices = parseChoices(body.choices);
    if (!choices) return fail('choicesRequired');
    out.choices = choices;
  }
  return { ok: true, value: out };
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

export interface SettingsInput {
  limits: Partial<ImsSettings>;
  approvals: Partial<Record<Process, number>>;
}

export function parseSettings(body: Body): Result<SettingsInput> {
  const limits: SettingsInput['limits'] = {};
  if ('weight_tolerance_pct' in body) {
    const pct = body.weight_tolerance_pct;
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      return fail('toleranceInvalid');
    }
    limits.weight_tolerance_pct = Math.round(pct * 100) / 100;
  }
  if ('approval_reminder_hours' in body) {
    if (!isInt(body.approval_reminder_hours, 1, 168)) return fail('reminderInvalid');
    limits.approval_reminder_hours = body.approval_reminder_hours;
  }
  if ('draft_days' in body) {
    if (!isInt(body.draft_days, 1, 90)) return fail('draftDaysInvalid');
    limits.draft_days = body.draft_days;
  }
  const approvals: SettingsInput['approvals'] = {};
  if ('approvals' in body) {
    const map = asBody(body.approvals);
    if (!map) return fail('invalidRequest');
    for (const [key, count] of Object.entries(map)) {
      const process = PROCESSES.find((p) => p === key);
      if (!process || !isInt(count, 0, 10)) return fail('approvalsInvalid');
      approvals[process] = count;
    }
  }
  return { ok: true, value: { limits, approvals } };
}
