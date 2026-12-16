import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import {
  BadRequestError,
  imsErrorResponse,
  NotFoundError,
  readBody,
  requireImsAdmin,
  unwrap,
} from '@/lib/ims/server';
import { FIELD_COLUMNS } from '@/lib/ims/types';
import { parseFieldUpdate } from '@/lib/ims/validate';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { supabase } = await requireImsAdmin();
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    const values = await readBody(request, parseFieldUpdate);
    if (Object.keys(values).length === 0) throw new BadRequestError('invalidRequest');
    const field = unwrap(
      await supabase.from('ims_entry_fields').update(values).eq('id', id).select(FIELD_COLUMNS).maybeSingle(),
    );
    if (!field) throw new NotFoundError();
    return NextResponse.json({ field });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

/** Only custom fields can be deleted; the database keeps the built-in ones. */
export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { supabase } = await requireImsAdmin();
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    const deleted = unwrap(
      await supabase.from('ims_entry_fields').delete().eq('id', id).select('id').maybeSingle(),
    );
    if (!deleted) throw new NotFoundError();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
