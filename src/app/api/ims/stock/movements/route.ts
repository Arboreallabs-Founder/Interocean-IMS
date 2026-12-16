import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import type { StockMovement } from '@/lib/ims/entry-types';
import { BadRequestError, imsErrorResponse, requirePermission, unwrap } from '@/lib/ims/server';

/** Everything that happened to one lot at one location, newest first. */
export async function GET(request: Request) {
  try {
    const { supabase } = await requirePermission('stock.view', 'stock.adjust');
    const params = new URL(request.url).searchParams;
    const lot = params.get('lot') ?? '';
    const location = params.get('location') ?? '';
    if (!isUuid(lot) || !isUuid(location)) throw new BadRequestError('invalidRequest');
    const rows =
      unwrap(
        await supabase
          .from('ims_stock_movements')
          .select('id, kind, weight_kg, created_at, entry_id')
          .eq('lot_id', lot)
          .eq('location_id', location)
          .order('id', { ascending: false })
          .limit(500),
      ) ?? [];
    const entries = rows.length
      ? unwrap(await supabase.from('ims_entries').select('id, ref').in('id', [...new Set(rows.map((r) => r.entry_id))]))
      : [];
    const refs = new Map((entries ?? []).map((e) => [e.id, e.ref as string]));
    const movements: StockMovement[] = rows.map((r) => ({
      ...r,
      weight_kg: Number(r.weight_kg),
      ref: refs.get(r.entry_id) ?? null,
    }));
    return NextResponse.json({ movements });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
