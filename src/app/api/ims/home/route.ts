import { NextResponse } from 'next/server';

import { loadStock, SUMMARY_COLUMNS, toSummaries } from '@/lib/ims/entries';
import { can } from '@/lib/ims/permissions';
import { getImsContext, imsErrorResponse, unwrap } from '@/lib/ims/server';

/** The dashboard: how much is waiting for you, your own open entries, and stock if you may see it. */
export async function GET() {
  try {
    const { supabase, access } = await getImsContext();
    const [waiting, mine, stock] = await Promise.all([
      supabase.rpc('ims_waiting_for_me'),
      supabase
        .from('ims_entries')
        .select(SUMMARY_COLUMNS)
        .eq('created_by', access.staff_id)
        .in('status', ['draft', 'rejected', 'pending'])
        .order('updated_at', { ascending: false })
        .limit(10),
      can(access, 'stock.view') ? loadStock(supabase) : null,
    ]);
    return NextResponse.json({
      waiting: (unwrap(waiting) as string[] | null)?.length ?? 0,
      mine: await toSummaries(supabase, unwrap(mine)),
      stock,
    });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
