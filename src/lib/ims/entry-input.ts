// Shape checks for entry requests. What each detail may contain is checked
// in the database (ims_save_purchase), against the fields the admin set up.

import { isUuid } from '@/lib/api/v1/pagination';
import type { EntryValue } from './entry-types';
import type { Result } from './validate';

type Body = Record<string, unknown>;
const invalid = { ok: false, error: 'invalidRequest' } as const;

function plainValues(value: unknown): value is Record<string, EntryValue> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))
  );
}

export interface PurchaseInput {
  values: Record<string, EntryValue>;
  /** Only the prices the person typed; a missing one is left as it is. */
  prices: Record<string, EntryValue>;
}

export function parsePurchase(body: Body): Result<PurchaseInput> {
  const { values, prices } = body;
  if (!plainValues(values) || !plainValues(prices)) return invalid;
  for (const key of ['to_location', 'grade', 'supplier']) {
    const id = values[key];
    if (id && !(typeof id === 'string' && isUuid(id))) return invalid;
  }
  return { ok: true, value: { values, prices } };
}

export type EntryAction =
  | { action: 'submit' | 'withdraw' | 'cancel' }
  | { action: 'approve'; revision: number }
  | { action: 'reject'; revision: number; reason: string }
  | { action: 'correct' | 'void'; reason: string };

export function parseAction(body: Body): Result<EntryAction> {
  const { action, revision } = body;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  switch (action) {
    case 'submit':
    case 'withdraw':
    case 'cancel':
      return { ok: true, value: { action } };
    case 'approve':
      return Number.isInteger(revision) ? { ok: true, value: { action, revision: revision as number } } : invalid;
    case 'reject':
    case 'correct':
    case 'void':
      if (!reason) return { ok: false, error: 'reasonRequired' };
      if (reason.length > 1000) return { ok: false, error: 'textTooLong' };
      if (action !== 'reject') return { ok: true, value: { action, reason } };
      return Number.isInteger(revision) ? { ok: true, value: { action, revision: revision as number, reason } } : invalid;
    default:
      return invalid;
  }
}

export interface AdjustmentInput {
  lot_id: string;
  location_id: string;
  counted_kg: number;
  reason: string;
}

export function parseAdjustment(body: Body): Result<AdjustmentInput> {
  const { lot_id, location_id, counted_kg } = body;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (typeof lot_id !== 'string' || !isUuid(lot_id) || typeof location_id !== 'string' || !isUuid(location_id)) {
    return invalid;
  }
  if (typeof counted_kg !== 'number' || !Number.isFinite(counted_kg) || counted_kg < 0) {
    return { ok: false, error: 'fieldInvalid' };
  }
  if (!reason) return { ok: false, error: 'reasonRequired' };
  if (reason.length > 1000) return { ok: false, error: 'textTooLong' };
  return { ok: true, value: { lot_id, location_id, counted_kg, reason } };
}

/** The real type from the first bytes, whatever the file calls itself. */
export function sniffFileType(bytes: Uint8Array): { mime: string; ext: string } | null {
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  const ascii = (from: number, text: string) => [...text].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (starts(0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', ext: 'jpg' };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { mime: 'image/png', ext: 'png' };
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return { mime: 'image/webp', ext: 'webp' };
  if (ascii(0, '%PDF-')) return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}
