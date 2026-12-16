import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import { imsErrorResponse, NotFoundError, readBody, requireImsAdmin } from '@/lib/ims/server';
import { saveStaff } from '@/lib/ims/staff';
import { parseStaff } from '@/lib/ims/validate';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { supabase } = await requireImsAdmin();
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    await saveStaff(supabase, id, await readBody(request, parseStaff));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
