import { NextResponse } from 'next/server';

import { imsErrorResponse, readBody, requireImsAdmin, unwrap } from '@/lib/ims/server';
import { PROCESSES, type ProcessSetting } from '@/lib/ims/types';
import { parseSettings } from '@/lib/ims/validate';

export async function GET() {
  try {
    const { supabase } = await requireImsAdmin();
    const [limits, approvals, counts] = await Promise.all([
      supabase.from('ims_settings').select('weight_tolerance_pct, approval_reminder_hours, draft_days').single(),
      supabase.from('ims_process_settings').select('process, required_approvals'),
      supabase.rpc('ims_approver_counts'),
    ]);
    const required = unwrap(approvals) ?? [];
    const approvers = (unwrap(counts) ?? []) as { process: string; approvers: number }[];
    const processes: ProcessSetting[] = PROCESSES.map((process) => ({
      process,
      required_approvals: required.find((r) => r.process === process)?.required_approvals ?? 0,
      approvers: approvers.find((a) => a.process === process)?.approvers ?? 0,
    }));
    return NextResponse.json({ settings: unwrap(limits), processes });
  } catch (err) {
    return imsErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const { supabase } = await requireImsAdmin();
    const { limits, approvals } = await readBody(request, parseSettings);
    unwrap(await supabase.rpc('ims_save_settings', { p_limits: limits, p_approvals: approvals }));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return imsErrorResponse(err);
  }
}
