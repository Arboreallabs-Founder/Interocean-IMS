import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import { sniffFileType } from '@/lib/ims/entry-input';
import { MAX_FILE_BYTES } from '@/lib/ims/entry-types';
import { BadRequestError, getImsContext, imsErrorResponse, NotFoundError, unwrap } from '@/lib/ims/server';

/** Attach a photo or PDF to a draft. Storage rules only accept files for your own open entries. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { supabase, accountId } = await getImsContext();
    const { id } = await params;
    if (!isUuid(id)) throw new NotFoundError();

    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    const fieldKey = form?.get('field_key');
    if (!(file instanceof File) || typeof fieldKey !== 'string') throw new BadRequestError('invalidRequest');
    if (file.size > MAX_FILE_BYTES) throw new BadRequestError('fileTooLarge');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffFileType(bytes);
    if (!type) throw new BadRequestError('fileTypeInvalid');

    const path = `${accountId}/${id}/${randomUUID()}.${type.ext}`;
    const { error } = await supabase.storage.from('ims-files').upload(path, bytes, { contentType: type.mime });
    if (error) {
      console.error('[ims files] upload failed:', error);
      throw new BadRequestError('uploadFailed');
    }
    const fileId = unwrap(
      await supabase.rpc('ims_add_entry_file', {
        p_entry_id: id,
        p_field_key: fieldKey,
        p_path: path,
        p_file_name: file.name.trim().slice(-200) || `file.${type.ext}`,
        p_mime_type: type.mime,
        p_sha256: createHash('sha256').update(bytes).digest('hex'),
      }),
    );
    return NextResponse.json({ id: fileId }, { status: 201 });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
