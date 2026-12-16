import type { SupabaseClient } from '@supabase/supabase-js';

import { unwrap } from './server';
import type { StaffInput } from './validate';

/** Saves the person, their switches and their locations in one transaction. */
export async function saveStaff(
  supabase: SupabaseClient,
  id: string | null,
  input: StaffInput,
): Promise<string> {
  return unwrap(
    await supabase.rpc('ims_save_staff', {
      p_staff_id: id,
      p_full_name: input.full_name,
      p_phone: input.phone,
      p_is_active: input.is_active,
      p_is_admin: input.is_admin,
      p_all_locations: input.all_locations,
      p_location_ids: input.location_ids,
      p_permissions: input.permissions,
    }),
  );
}
