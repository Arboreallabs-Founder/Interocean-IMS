import { NextResponse } from 'next/server';

import {
  imsErrorResponse,
  LIST_CONFIG,
  NotFoundError,
  readBody,
  requireListEdit,
  requireListRead,
  unwrap,
} from '@/lib/ims/server';
import { isListName, parseListItem } from '@/lib/ims/validate';

// Locations, grades, clients and suppliers behave the same way: list, add,
// change, deactivate. Nothing is deleted, so old entries keep their names.

type Context = { params: Promise<{ list: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const { list } = await params;
    if (!isListName(list)) throw new NotFoundError();
    const { supabase } = await requireListRead(list);
    const { table, columns } = LIST_CONFIG[list];
    const items = unwrap(await supabase.from(table).select(columns).order('name'));
    return NextResponse.json({ items });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { list } = await params;
    if (!isListName(list)) throw new NotFoundError();
    const { supabase, accountId } = await requireListEdit(list);
    const { table, columns } = LIST_CONFIG[list];
    const values = await readBody(request, (body) => parseListItem(list, body, false));
    const item = unwrap(
      await supabase.from(table).insert({ ...values, account_id: accountId }).select(columns).single(),
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
