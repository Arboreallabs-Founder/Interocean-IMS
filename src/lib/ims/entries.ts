// Reading entries on the server. Every query uses the caller's own client,
// so the database decides which rows, prices and files come back.

import { NotFoundError, unwrap, type ImsContext } from './server';
import type {
  EntryDecision,
  EntryDetail,
  EntryFile,
  EntryState,
  EntrySummary,
  EntryValue,
  StockRow,
} from './entry-types';
import { FIELD_COLUMNS, type EntryField } from './types';

type Supabase = ImsContext['supabase'];

export const SUMMARY_COLUMNS =
  'id, ref, process, status, is_void, correction_of, created_by_name, created_at, submitted_at, entry_date, weight_kg, location_id, grade_id, details';

interface SummaryRow extends Omit<EntrySummary, 'is_correction' | 'location' | 'grade' | 'boat_name' | 'challan_no'> {
  correction_of: string | null;
  location_id: string | null;
  grade_id: string | null;
  details: Record<string, EntryValue>;
}

/** Location and grade names by id. Both lists are short and open to all staff. */
async function loadNames(supabase: Supabase): Promise<Map<string | null, string>> {
  const [locations, grades] = await Promise.all([
    supabase.from('ims_locations').select('id, name'),
    supabase.from('ims_grades').select('id, name'),
  ]);
  return new Map([...(unwrap(locations) ?? []), ...(unwrap(grades) ?? [])].map((r) => [r.id, r.name]));
}

export async function toSummaries(supabase: Supabase, rows: unknown[] | null): Promise<EntrySummary[]> {
  if (!rows?.length) return [];
  const names = await loadNames(supabase);
  return (rows as SummaryRow[]).map(({ correction_of, location_id, grade_id, details, ...row }) => ({
    ...row,
    weight_kg: row.weight_kg === null ? null : Number(row.weight_kg),
    is_correction: correction_of !== null,
    location: names.get(location_id) ?? null,
    grade: names.get(grade_id) ?? null,
    boat_name: (details.boat_name as string) ?? null,
    challan_no: (details.challan_no as string) ?? null,
  }));
}

export async function loadEntry({ supabase }: ImsContext, id: string): Promise<EntryDetail> {
  const [entryResult, state, prices, files, decisions] = await Promise.all([
    supabase
      .from('ims_entries')
      .select(
        'id, ref, process, status, revision, required_approvals, created_by_name, created_at, submitted_at, decided_at, is_void, reason, location_id, grade_id, supplier_id, weight_kg, entry_date, details',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.rpc('ims_entry_state', { p_entry_id: id }),
    supabase.from('ims_entry_prices').select('field_key, amount').eq('entry_id', id),
    supabase.from('ims_entry_files').select('id, field_key, file_name, mime_type').eq('entry_id', id).order('created_at'),
    supabase
      .from('ims_entry_decisions')
      .select('revision, staff_name, approved, reason, created_at')
      .eq('entry_id', id)
      .order('created_at'),
  ]);
  const row = unwrap(entryResult);
  if (!row) throw new NotFoundError();
  const { location_id, grade_id, supplier_id, weight_kg, entry_date, details, ...entry } = row;
  const fields = unwrap(
    await supabase.from('ims_entry_fields').select(FIELD_COLUMNS).eq('process', entry.process).order('position').order('created_at'),
  );
  return {
    ...entry,
    values: {
      ...(details as Record<string, EntryValue>),
      to_location: location_id,
      grade: grade_id,
      supplier: supplier_id,
      weight: weight_kg === null ? null : Number(weight_kg),
      entry_date,
    },
    prices: Object.fromEntries((unwrap(prices) ?? []).map((p) => [p.field_key, Number(p.amount)])),
    files: (unwrap(files) ?? []) as EntryFile[],
    decisions: (unwrap(decisions) ?? []) as EntryDecision[],
    state: unwrap(state) as EntryState,
    fields: (fields ?? []) as unknown as EntryField[],
  } as EntryDetail;
}

export async function loadStock(supabase: Supabase): Promise<StockRow[]> {
  const [names, stock] = await Promise.all([
    loadNames(supabase),
    supabase
      .from('ims_stock')
      .select('location_id, grade_id, lot_id, lot_ref, boat_name, received_at, weight_kg')
      .order('received_at'),
  ]);
  return (unwrap(stock) ?? []).map((row) => ({
    ...row,
    weight_kg: Number(row.weight_kg),
    location: names.get(row.location_id) ?? '',
    grade: names.get(row.grade_id) ?? '',
  }));
}

/** Entries waiting for this person's approval, oldest first. */
export async function loadWaiting(supabase: Supabase): Promise<EntrySummary[]> {
  const ids = (unwrap(await supabase.rpc('ims_waiting_for_me')) ?? []) as string[];
  if (ids.length === 0) return [];
  const rows = unwrap(
    await supabase.from('ims_entries').select(SUMMARY_COLUMNS).in('id', ids.slice(0, 200)).order('submitted_at'),
  );
  return toSummaries(supabase, rows);
}
