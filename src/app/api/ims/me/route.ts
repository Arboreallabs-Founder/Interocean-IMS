import { NextResponse } from 'next/server';

import { getImsContext, imsErrorResponse } from '@/lib/ims/server';

/** What the signed-in person may do. The screens use it to decide what to show. */
export async function GET() {
  try {
    const { access } = await getImsContext();
    return NextResponse.json({ access });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
