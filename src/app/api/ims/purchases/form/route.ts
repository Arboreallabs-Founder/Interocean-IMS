import { NextResponse } from 'next/server';

import type { PurchaseOptions } from '@/lib/ims/entry-types';
import { getImsContext, imsErrorResponse, unwrap } from '@/lib/ims/server';
import { FIELD_COLUMNS } from '@/lib/ims/types';

/** What the purchase form asks for, and the choices in its lists. */
export async function GET() {
  try {
    const { supabase } = await getImsContext();
    const [options, fields] = await Promise.all([
      supabase.rpc('ims_purchase_options'),
      supabase.from('ims_entry_fields').select(FIELD_COLUMNS).eq('process', 'purchase').order('position').order('created_at'),
    ]);
    return NextResponse.json({ options: unwrap(options) as PurchaseOptions, fields: unwrap(fields) });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
