import { NextResponse } from 'next/server';

import { SUMMARY_COLUMNS, toSummaries } from '@/lib/ims/entries';
import { ENTRY_STATUSES } from '@/lib/ims/entry-types';
import { parsePurchase } from '@/lib/ims/entry-input';
import { getImsContext, imsErrorResponse, readBody, unwrap } from '@/lib/ims/server';

const PAGE_SIZE = 50;

/** Purchases the caller may see, newest first. Without a status, cancelled ones are left out. */
export async function GET(request: Request) {
  try {
    const { supabase } = await getImsContext();
    const params = new URL(request.url).searchParams;
    const status = params.get('status');
    const search = (params.get('q') ?? '').trim().toLowerCase().slice(0, 100);
    const offset = Math.max(0, Math.floor(Number(params.get('offset')) || 0));

    let query = supabase.from('ims_entries').select(SUMMARY_COLUMNS).eq('process', 'purchase');
    query = ENTRY_STATUSES.some((s) => s === status) ? query.eq('status', status) : query.neq('status', 'cancelled');
    // Typed text is looked for as it is, so "%" and "_" lose their special meaning.
    if (search) query = query.ilike('search', `%${search.replace(/[\\%_]/g, '\\$&')}%`);
    // One extra row tells whether there is another page.
    const rows = unwrap(await query.order('ref_no', { ascending: false }).range(offset, offset + PAGE_SIZE)) ?? [];
    return NextResponse.json({
      items: await toSummaries(supabase, rows.slice(0, PAGE_SIZE)),
      has_more: rows.length > PAGE_SIZE,
    });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

/** Start a purchase as a draft. */
export async function POST(request: Request) {
  try {
    const { supabase } = await getImsContext();
    const { values, prices } = await readBody(request, parsePurchase);
    const id = unwrap(
      await supabase.rpc('ims_save_purchase', { p_entry_id: null, p_values: values, p_prices: prices }),
    ) as string;
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
