import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import { loadEntry } from '@/lib/ims/entries';
import { parseAction, parsePurchase } from '@/lib/ims/entry-input';
import { getImsContext, imsErrorResponse, NotFoundError, readBody, unwrap } from '@/lib/ims/server';

type Context = { params: Promise<{ id: string }> };

async function entryId(params: Context['params']): Promise<string> {
  const { id } = await params;
  if (!isUuid(id)) throw new NotFoundError();
  return id;
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const ctx = await getImsContext();
    return NextResponse.json({ entry: await loadEntry(ctx, await entryId(params)) });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

/** Change a draft or rejected purchase. */
export async function PUT(request: Request, { params }: Context) {
  try {
    const { supabase } = await getImsContext();
    const id = await entryId(params);
    const { values, prices } = await readBody(request, parsePurchase);
    unwrap(await supabase.rpc('ims_save_purchase', { p_entry_id: id, p_values: values, p_prices: prices }));
    return NextResponse.json({ id });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

/** Move an entry on. The database functions check who may do what, and when. */
export async function POST(request: Request, { params }: Context) {
  try {
    const { supabase } = await getImsContext();
    const p_entry_id = await entryId(params);
    const input = await readBody(request, parseAction);
    switch (input.action) {
      case 'submit':
        return NextResponse.json({ status: unwrap(await supabase.rpc('ims_submit_entry', { p_entry_id })) });
      case 'withdraw':
        unwrap(await supabase.rpc('ims_withdraw_entry', { p_entry_id }));
        return NextResponse.json({ status: 'draft' });
      case 'cancel':
        unwrap(await supabase.rpc('ims_cancel_entry', { p_entry_id }));
        return NextResponse.json({ status: 'cancelled' });
      case 'approve':
      case 'reject': {
        const status = unwrap(
          await supabase.rpc('ims_decide_entry', {
            p_entry_id,
            p_revision: input.revision,
            p_approve: input.action === 'approve',
            p_reason: input.action === 'reject' ? input.reason : null,
          }),
        );
        return NextResponse.json({ status });
      }
      case 'correct':
      case 'void': {
        const id = unwrap(
          await supabase.rpc('ims_start_correction', {
            p_entry_id,
            p_void: input.action === 'void',
            p_reason: input.reason,
          }),
        );
        return NextResponse.json({ id }, { status: 201 });
      }
    }
  } catch (err) {
    return imsErrorResponse(err);
  }
}
