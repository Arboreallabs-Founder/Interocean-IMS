import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { ForbiddenError, getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { getT } from '@/lib/i18n/translate';
import { can, type ImsAccess, type Permission } from './permissions';
import type { ListName } from './types';
import { asBody, type Result } from './validate';

const t = getT('Api');

export interface ImsContext {
  /** The caller's own client: row-level security applies to every query. */
  supabase: SupabaseClient;
  accountId: string;
  access: ImsAccess;
}

export async function getImsContext(): Promise<ImsContext> {
  const { supabase, accountId } = await getCurrentAccount();
  const { data, error } = await supabase.rpc('ims_my_access');
  if (error || !data) {
    if (error) console.error('[getImsContext] ims_my_access failed:', error);
    throw new ForbiddenError();
  }
  return { supabase, accountId, access: data as ImsAccess };
}

export async function requireImsAdmin(): Promise<ImsContext> {
  const ctx = await getImsContext();
  if (!ctx.access.is_admin) throw new ForbiddenError();
  return ctx;
}

/** Passes when the caller has at least one of `permissions`. */
export async function requirePermission(...permissions: Permission[]): Promise<ImsContext> {
  const ctx = await getImsContext();
  if (!permissions.some((p) => can(ctx.access, p))) throw new ForbiddenError();
  return ctx;
}

// ------------------------------------------------------------
// Lists: locations, grades, clients and suppliers
// ------------------------------------------------------------
const PARTY_COLUMNS = 'id, name, phone, address, gstin, notes, is_active';

export const LIST_CONFIG: Record<ListName, { table: string; columns: string }> = {
  locations: { table: 'ims_locations', columns: 'id, name, kind, is_active' },
  grades: { table: 'ims_grades', columns: 'id, name, notes, is_active' },
  clients: { table: 'ims_clients', columns: PARTY_COLUMNS },
  suppliers: { table: 'ims_suppliers', columns: PARTY_COLUMNS },
};

const isParty = (list: ListName) => list === 'clients' || list === 'suppliers';

export function requireListRead(list: ListName): Promise<ImsContext> {
  return isParty(list) ? requirePermission('parties.view', 'parties.edit') : getImsContext();
}

export function requireListEdit(list: ListName): Promise<ImsContext> {
  return isParty(list) ? requirePermission('parties.edit') : requireImsAdmin();
}

// ------------------------------------------------------------
// Responses
// ------------------------------------------------------------
export class BadRequestError extends Error {}
export class NotFoundError extends Error {}

/** Parse and validate the JSON body, or throw a 400 with a readable message. */
export async function readBody<T>(
  request: Request,
  parse: (body: Record<string, unknown>) => Result<T>,
): Promise<T> {
  const body = asBody(await request.json().catch(() => null));
  const result = body ? parse(body) : ({ ok: false, error: 'invalidRequest' } as const);
  if (!result.ok) throw new BadRequestError(result.error);
  return result.value;
}

interface DbError {
  code?: string;
  message: string;
}

/** Throw on a failed query; `imsErrorResponse` turns it into a reply. */
export function unwrap<T>(result: { data: T; error: DbError | null }): T {
  if (result.error) throw new DatabaseError(result.error);
  return result.data;
}

class DatabaseError extends Error {
  readonly code?: string;
  constructor(error: DbError) {
    super(error.message);
    this.code = error.code;
  }
}

/** Database refusals a person can act on: [text in the message, key, status]. */
const KNOWN_REFUSALS: [string, string, number][] = [
  ['ims_not_enough_approvers', 'notEnoughApprovers', 409],
  ['ims_admin_cannot_be_deactivated', 'adminCannotBeDeactivated', 409],
  ['ims_admin_needs_login', 'adminNeedsLogin', 409],
  ['ims_owner_stays_admin', 'ownerStaysAdmin', 409],
  ['ims_staff_reachable', 'phoneOrLoginRequired', 400],
  ['idx_ims_staff_active_phone', 'phoneTaken', 409],
  ['ims_missing_fields', 'missingFields', 409],
  ['ims_field_invalid', 'fieldInvalid', 400],
  ['ims_entry_locked', 'entryLocked', 409],
  ['ims_entry_changed', 'entryChanged', 409],
  ['ims_own_entry', 'ownEntry', 403],
  ['ims_already_decided', 'alreadyDecided', 409],
  ['ims_reason_required', 'reasonRequired', 400],
  ['ims_stock_negative', 'stockNegative', 409],
  ['ims_no_change', 'noChange', 400],
  ['ims_too_many_files', 'tooManyFiles', 400],
  ['idx_ims_one_open_correction', 'correctionOpen', 409],
  ['idx_ims_one_pending_adjustment', 'adjustmentPending', 409],
];

export function imsErrorResponse(err: unknown): NextResponse {
  // `field` is the key of the detail at fault, so the form can point at it.
  const reply = (key: string, status: number, field?: string) =>
    NextResponse.json({ error: t(key), ...(field ? { field } : {}) }, { status });

  if (err instanceof BadRequestError) return reply(`ims.${err.message}`, 400);
  if (err instanceof NotFoundError) return reply('common.notFound', 404);
  if (err instanceof DatabaseError) {
    const known = KNOWN_REFUSALS.find(([text]) => err.message.includes(text));
    if (known) {
      return reply(`ims.${known[1]}`, known[2], err.message.match(/ims_field_invalid:([a-z0-9_]+)/)?.[1]);
    }
    if (err.code === '23505') return reply('ims.nameTaken', 409);
    if (err.code === '42501') return reply('ims.notAllowed', 403);
    if (err.code === 'P0002') return reply('common.notFound', 404);
    if (err.code?.startsWith('22') || err.code?.startsWith('23')) return reply('ims.invalidRequest', 400);
  }
  return toErrorResponse(err);
}
