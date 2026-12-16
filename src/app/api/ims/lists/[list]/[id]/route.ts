import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import {
  BadRequestError,
  imsErrorResponse,
  LIST_CONFIG,
  NotFoundError,
  readBody,
  requireListEdit,
  unwrap,
} from '@/lib/ims/server';
import { isListName, parseListItem } from '@/lib/ims/validate';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ list: string; id: string }> },
) {
  try {
    const { list, id } = await params;
    if (!isListName(list)) throw new NotFoundError();
    const { supabase } = await requireListEdit(list);
    if (!isUuid(id)) throw new NotFoundError();
    const { table, columns } = LIST_CONFIG[list];
    const values = await readBody(request, (body) => parseListItem(list, body, true));
    if (Object.keys(values).length === 0) throw new BadRequestError('invalidRequest');
    const item = unwrap(
      await supabase.from(table).update(values).eq('id', id).select(columns).maybeSingle(),
    );
    if (!item) throw new NotFoundError();
    return NextResponse.json({ item });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
