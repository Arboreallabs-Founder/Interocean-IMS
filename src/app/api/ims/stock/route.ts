import { NextResponse } from 'next/server';

import { loadStock, SUMMARY_COLUMNS, toSummaries } from '@/lib/ims/entries';
import { parseAdjustment } from '@/lib/ims/entry-input';
import { imsErrorResponse, readBody, requirePermission, unwrap } from '@/lib/ims/server';

export async function GET() {
  try {
    const { supabase } = await requirePermission('stock.view', 'stock.adjust');
    const [stock, pending] = await Promise.all([
      loadStock(supabase),
      supabase
        .from('ims_entries')
        .select(SUMMARY_COLUMNS)
        .eq('process', 'adjustment')
        .eq('status', 'pending')
        .order('submitted_at'),
    ]);
    return NextResponse.json({ stock, pending: await toSummaries(supabase, unwrap(pending)) });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

/** Ask for a lot to be set to the weight that was counted. */
export async function POST(request: Request) {
  try {
    const { supabase } = await requirePermission('stock.adjust');
    const input = await readBody(request, parseAdjustment);
    const id = unwrap(
      await supabase.rpc('ims_submit_adjustment', {
        p_lot_id: input.lot_id,
        p_location_id: input.location_id,
        p_counted_kg: input.counted_kg,
        p_reason: input.reason,
      }),
    );
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
