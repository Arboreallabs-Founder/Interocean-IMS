import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * Whether someone without an invitation can create the first account. Only
 * decides what the sign-up page shows; the database enforces the rule.
 */
export async function GET() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('ims_signup_is_open');
  if (error) console.error('[signup-status] check failed:', error);
  return NextResponse.json({ open: data === true }, { status: error ? 503 : 200 });
}
