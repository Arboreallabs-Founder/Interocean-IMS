'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { SettingsPanelHead } from '@/components/settings/settings-panel-head';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { ImsSettings, ProcessSetting } from '@/lib/ims/types';

const LIMITS = [
  { key: 'weight_tolerance_pct', min: 0, max: 100, step: 0.01 },
  { key: 'approval_reminder_hours', min: 1, max: 168, step: 1 },
  { key: 'draft_days', min: 1, max: 90, step: 1 },
] as const satisfies readonly { key: keyof ImsSettings; min: number; max: number; step: number }[];

interface Loaded {
  settings: ImsSettings;
  processes: ProcessSetting[];
}

/** Approvals needed per process, the weight limit and reminder times. */
export function ApprovalsPanel() {
  const t = useTranslations('Ims.approvals');
  const tc = useTranslations('Ims.common');
  const tp = useTranslations('Ims.process');
  const [processes, setProcesses] = useState<ProcessSetting[] | null>(null);
  // Text, not numbers, so a box can be empty while someone is typing.
  const [values, setValues] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { settings, processes } = await imsFetch<Loaded>('/api/ims/settings');
      setProcesses(processes);
      setValues({
        ...Object.fromEntries(LIMITS.map(({ key }) => [key, String(settings[key])])),
        ...Object.fromEntries(processes.map((p) => [p.process, String(p.required_approvals)])),
      });
      setFailed(false);
    } catch (err) {
      setFailed(true);
      toast.error(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    void load();
  }, [load]);

  if (!processes) {
    return failed ? (
      <Button variant="outline" onClick={() => void load()}>
        {tc('retry')}
      </Button>
    ) : (
      <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={tc('loading')} />
    );
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await imsFetch('/api/ims/settings', 'PATCH', {
        ...Object.fromEntries(LIMITS.map(({ key }) => [key, Number(values[key])])),
        approvals: Object.fromEntries(processes.map((p) => [p.process, Number(values[p.process])])),
      });
      toast.success(tc('saved'));
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const input = (key: string, min: number, max: number, step: number) => (
    <Input
      id={`ims-${key}`}
      className="w-24"
      type="number"
      required
      min={min}
      max={max}
      step={step}
      value={values[key] ?? ''}
      onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
    />
  );

  return (
    <form onSubmit={save}>
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {processes.map((p) => (
          <li key={p.process} className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <Label htmlFor={`ims-${p.process}`}>{tp(p.process)}</Label>
              <p
                className={
                  p.required_approvals > p.approvers
                    ? 'mt-1 text-xs text-destructive'
                    : 'mt-1 text-xs text-muted-foreground'
                }
              >
                {p.required_approvals > p.approvers
                  ? t('tooFewApprovers', { count: p.approvers })
                  : t('approvers', { count: p.approvers })}
              </p>
            </div>
            {input(p.process, 0, 10, 1)}
          </li>
        ))}
      </ul>

      <h3 className="mt-8 mb-3 text-base font-semibold text-foreground">{t('limitsTitle')}</h3>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {LIMITS.map(({ key, min, max, step }) => (
          <li key={key} className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <Label htmlFor={`ims-${key}`}>{t(`limit.${key}`)}</Label>
              <p className="mt-1 text-xs text-muted-foreground">{t(`limitHint.${key}`)}</p>
            </div>
            {input(key, min, max, step)}
          </li>
        ))}
      </ul>
      <Button type="submit" className="mt-5" disabled={saving}>
        {saving ? tc('saving') : tc('save')}
      </Button>
    </form>
  );
}
