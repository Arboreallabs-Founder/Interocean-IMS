import { NextResponse } from 'next/server';

import type { Permission } from '@/lib/ims/permissions';
import { imsErrorResponse, readBody, requireImsAdmin, unwrap } from '@/lib/ims/server';
import { saveStaff } from '@/lib/ims/staff';
import type { StaffMember } from '@/lib/ims/types';
import { parseStaff } from '@/lib/ims/validate';

export async function GET() {
  try {
    const { supabase, accountId } = await requireImsAdmin();
    const [staffResult, profilesResult] = await Promise.all([
      supabase
        .from('ims_staff')
        .select(
          'id, user_id, full_name, phone, is_active, all_locations, ims_staff_permissions(permission), ims_staff_locations(location_id)',
        )
        .order('full_name'),
      supabase.from('profiles').select('user_id, email, account_role').eq('account_id', accountId),
    ]);
    const profiles = new Map((unwrap(profilesResult) ?? []).map((p) => [p.user_id as string, p]));

    const staff: StaffMember[] = (unwrap(staffResult) ?? []).map((s) => {
      const profile = s.user_id ? profiles.get(s.user_id) : undefined;
      return {
        id: s.id,
        full_name: s.full_name,
        phone: s.phone,
        is_active: s.is_active,
        has_login: !!s.user_id,
        email: profile?.email ?? null,
        is_admin: profile?.account_role === 'owner' || profile?.account_role === 'admin',
        is_owner: profile?.account_role === 'owner',
        all_locations: s.all_locations,
        location_ids: s.ims_staff_locations.map((l) => l.location_id as string),
        permissions: s.ims_staff_permissions.map((p) => p.permission as Permission),
      };
    });
    return NextResponse.json({ staff });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase } = await requireImsAdmin();
    const id = await saveStaff(supabase, null, await readBody(request, parseStaff));
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
