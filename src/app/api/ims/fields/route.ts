import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';

import { getImsContext, imsErrorResponse, readBody, requireImsAdmin, unwrap } from '@/lib/ims/server';
import { FIELD_COLUMNS } from '@/lib/ims/types';
import { parseNewField } from '@/lib/ims/validate';

export async function GET() {
  try {
    const { supabase } = await getImsContext();
    const fields = unwrap(
      await supabase.from('ims_entry_fields').select(FIELD_COLUMNS).order('position').order('created_at'),
    );
    return NextResponse.json({ fields });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireImsAdmin();
    const values = await readBody(request, parseNewField);
    // Not derived from the label, so renaming a field never orphans values.
    const key = `custom_${randomUUID().replaceAll('-', '')}`;
    const field = unwrap(
      await supabase
        .from('ims_entry_fields')
        .insert({ ...values, account_id: accountId, key })
        .select(FIELD_COLUMNS)
        .single(),
    );
    return NextResponse.json({ field }, { status: 201 });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
