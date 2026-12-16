import { NextResponse } from 'next/server';

import { loadWaiting } from '@/lib/ims/entries';
import { getImsContext, imsErrorResponse } from '@/lib/ims/server';

export async function GET() {
  try {
    const { supabase } = await getImsContext();
    return NextResponse.json({ items: await loadWaiting(supabase) });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
