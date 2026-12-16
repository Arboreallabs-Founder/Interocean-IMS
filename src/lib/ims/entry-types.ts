import type { EntryField } from './types';

export const ENTRY_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'cancelled', 'corrected'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
export type EntryProcess = 'purchase' | 'adjustment';

export type EntryValue = string | number | null;

/** One line in a list of entries. */
export interface EntrySummary {
  id: string;
  ref: string;
  process: EntryProcess;
  status: EntryStatus;
  is_void: boolean;
  is_correction: boolean;
  created_by_name: string;
  created_at: string;
  submitted_at: string | null;
  entry_date: string | null;
  weight_kg: number | null;
  location: string | null;
  grade: string | null;
  boat_name: string | null;
  challan_no: string | null;
}

export interface EntryFile {
  id: string;
  field_key: string;
  file_name: string;
  mime_type: string;
}

export interface EntryDecision {
  revision: number;
  staff_name: string;
  approved: boolean;
  reason: string | null;
  created_at: string;
}

export interface EntryWarning {
  code: 'duplicate_challan' | 'duplicate_file' | 'net_weight';
  refs: string;
}

/** From ims_entry_state(): names, warnings and what the viewer may do. */
export interface EntryState {
  location: string | null;
  grade: string | null;
  supplier: string | null;
  lot: string | null;
  missing: string[];
  warnings: EntryWarning[];
  hidden_prices: string[];
  hidden_files: number;
  corrects: { id: string; ref: string } | null;
  corrected_by: { id: string; ref: string; status: EntryStatus } | null;
  can_edit: boolean;
  can_approve: boolean;
  can_withdraw: boolean;
  can_cancel: boolean;
  can_correct: boolean;
}

export interface EntryDetail {
  id: string;
  ref: string;
  process: EntryProcess;
  status: EntryStatus;
  revision: number;
  required_approvals: number | null;
  created_by_name: string;
  created_at: string;
  submitted_at: string | null;
  decided_at: string | null;
  is_void: boolean;
  reason: string | null;
  /** Keyed by field: ids for references, kg for weights, ISO text for dates. */
  values: Record<string, EntryValue>;
  prices: Record<string, number>;
  files: EntryFile[];
  decisions: EntryDecision[];
  state: EntryState;
  fields: EntryField[];
}

export type ReferenceKey = 'to_location' | 'grade' | 'supplier';
export type PurchaseOptions = Record<ReferenceKey, { id: string; name: string }[]>;

/** Weight of one lot at one location. */
export interface StockRow {
  location_id: string;
  location: string;
  grade_id: string;
  grade: string;
  lot_id: string;
  lot_ref: string;
  boat_name: string | null;
  received_at: string;
  weight_kg: number;
}

export interface StockMovement {
  id: number;
  kind: 'purchase' | 'reversal' | 'adjustment';
  weight_kg: number;
  created_at: string;
  entry_id: string;
  /** Null when the viewer may not open the entry. */
  ref: string | null;
}

export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
