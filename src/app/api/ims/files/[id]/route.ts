import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import { getImsContext, imsErrorResponse, NotFoundError, unwrap } from '@/lib/ims/server';

type Context = { params: Promise<{ id: string }> };

/** Show a file. The row and the stored file are both hidden from people who may not see prices. */
export async function GET(_request: Request, { params }: Context) {
  try {
    const { supabase } = await getImsContext();
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    const file = unwrap(
      await supabase.from('ims_entry_files').select('path, file_name, mime_type').eq('id', id).maybeSingle(),
    );
    if (!file) throw new NotFoundError();
    const { data, error } = await supabase.storage.from('ims-files').download(file.path);
    if (error || !data) {
      console.error('[ims files] download failed:', error);
      throw new NotFoundError();
    }
    return new Response(data.stream(), {
      headers: {
        'Content-Type': file.mime_type,
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
        'X-Content-Type-Options': 'nosniff',
        // Permissions can change, so the browser must ask every time.
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { supabase } = await getImsContext();
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();
    unwrap(await supabase.rpc('ims_remove_entry_file', { p_file_id: id }));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
