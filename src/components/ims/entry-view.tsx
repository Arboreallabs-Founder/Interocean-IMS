'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, FileText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { StatusBadge } from '@/components/ims/entry-list';
import { ReasonDialog } from '@/components/ims/reason-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { announceEntryChange } from '@/hooks/use-waiting-count';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { EntryDetail, EntryStatus } from '@/lib/ims/entry-types';
import { formatChange, formatDate, formatDateTime, formatMoney, formatNumber, formatWeight } from '@/lib/ims/format';
import type { EntryField } from '@/lib/ims/types';

/** How a detail reads on screen, or null when it is empty. */
function show(entry: EntryDetail, field: Pick<EntryField, 'key' | 'field_type'>): string | null {
  const { state } = entry;
  if (field.key === 'to_location') return state.location;
  if (field.key === 'grade') return state.grade;
  if (field.key === 'supplier') return state.supplier;
  if (field.field_type === 'money') {
    const price = entry.prices[field.key];
    return price === undefined ? null : formatMoney(price);
  }
  const value = entry.values[field.key];
  if (value === null || value === undefined) return null;
  if (field.key === 'entry_date') return formatDateTime(String(value));
  if (field.field_type === 'date') return formatDate(String(value));
  if (field.field_type === 'weight') return formatWeight(Number(value));
  return typeof value === 'number' ? formatNumber(value) : value;
}

type Dialog = 'reject' | 'correct' | 'void';

export function EntryView({ id }: { id: string }) {
  const t = useTranslations('Ims.entry');
  const tc = useTranslations('Ims.common');
  const router = useRouter();
  const [entry, setEntry] = useState<EntryDetail | null>(null);
  // The entry being corrected, to show what is different.
  const [before, setBefore] = useState<EntryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const load = useCallback(async () => {
    try {
      const { entry: loaded } = await imsFetch<{ entry: EntryDetail }>(`/api/ims/entries/${id}`);
      const original = loaded.state.corrects;
      // Not everyone who may correct or approve can open the original.
      const previous = original
        ? await imsFetch<{ entry: EntryDetail }>(`/api/ims/entries/${original.id}`).catch(() => null)
        : null;
      setEntry(loaded);
      setBefore(previous?.entry ?? null);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!entry) return <p className="text-sm text-muted-foreground">{tc('loading')}…</p>;
  const { state, values } = entry;

  const act = async (action: string, reason?: string): Promise<boolean> => {
    setBusy(true);
    try {
      const result = await imsFetch<{ status?: EntryStatus; id?: string }>(`/api/ims/entries/${id}`, 'POST', {
        action,
        revision: entry.revision,
        reason,
      });
      announceEntryChange();
      if (result.id) {
        router.push(action === 'correct' ? `/entries/${result.id}/edit` : `/entries/${result.id}`);
        return true;
      }
      toast.success(
        action === 'approve' && result.status === 'pending' ? t('done.approvePartly') : t(`done.${action}`),
      );
      setDialog(null);
      await load();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      // Someone else may have acted on it meanwhile.
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const label = (key: string) => entry.fields.find((f) => f.key === key)?.label ?? t('removedField');
  const rejection = entry.status === 'rejected' ? entry.decisions.findLast((d) => !d.approved) : undefined;
  const approvals = entry.decisions.filter((d) => d.approved && d.revision === entry.revision).length;
  const isDraft = entry.status === 'draft' || entry.status === 'rejected';

  const rows: { key: string; label: string; value: ReactNode; was?: string | null }[] = [];
  if (entry.process === 'adjustment') {
    rows.push(
      { key: 'location', label: t('adjust.location'), value: state.location },
      { key: 'grade', label: t('adjust.grade'), value: state.grade },
      { key: 'lot', label: t('adjust.lot'), value: state.lot },
      { key: 'system', label: t('adjust.system'), value: formatWeight(Number(values.system_kg)) },
      { key: 'counted', label: t('adjust.counted'), value: formatWeight(Number(values.counted_kg)) },
      { key: 'change', label: t('adjust.change'), value: formatChange(Number(values.weight)) },
    );
  } else {
    for (const f of entry.fields) {
      if (f.field_type === 'photo') continue;
      const value = state.hidden_prices.includes(f.key) ? t('priceHidden') : show(entry, f);
      const old = before && !before.state.hidden_prices.includes(f.key) ? show(before, f) : null;
      const changed = !!before && !entry.is_void && !state.hidden_prices.includes(f.key) && !before.state.hidden_prices.includes(f.key) && old !== value;
      if (value === null && !changed) continue;
      rows.push({
        key: f.key,
        label: f.key === 'purchase_price' ? t('pricePerTonne', { label: f.label }) : f.label,
        value: value ?? '—',
        was: changed ? (old ?? '—') : undefined,
      });
    }
    // Details saved under a field that has since been deleted.
    for (const [key, value] of Object.entries(values)) {
      if (value === null || key === 'supplier' || entry.fields.some((f) => f.key === key)) continue;
      rows.push({ key, label: t('removedField'), value });
    }
    const price = entry.prices.purchase_price;
    if (price !== undefined && typeof values.weight === 'number') {
      rows.push({ key: 'total', label: t('total'), value: formatMoney((price * values.weight) / 1000) });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t(`title.${entry.is_void ? 'void' : state.corrects ? 'correction' : entry.process}`, { ref: entry.ref })}
        </h1>
        <StatusBadge status={entry.status} />
      </div>

      {state.corrects ? (
        <p className="text-sm text-muted-foreground">
          {t.rich(`${entry.is_void ? 'voids' : 'corrects'}.${entry.decided_at && entry.status !== 'rejected' ? 'done' : 'open'}`, {
            ref: state.corrects.ref,
            link: (text) => (
              <Link href={`/entries/${state.corrects!.id}`} className="text-primary hover:underline">
                {text}
              </Link>
            ),
          })}
        </p>
      ) : null}
      {state.corrected_by ? (
        <p className="text-sm text-muted-foreground">
          {t.rich(state.corrected_by.status === 'pending' ? 'correctionWaiting' : 'correctedBy', {
            ref: state.corrected_by.ref,
            link: (text) => (
              <Link href={`/entries/${state.corrected_by!.id}`} className="text-primary hover:underline">
                {text}
              </Link>
            ),
          })}
        </p>
      ) : null}
      {entry.reason ? <Note title={t('reason')}>{entry.reason}</Note> : null}

      {rejection ? (
        <Note title={t('rejectedBy', { name: rejection.staff_name })} tone="bad">
          {rejection.reason}
        </Note>
      ) : null}
      {isDraft && state.missing.length > 0 ? (
        <Note title={t('missing')} tone="bad">
          {state.missing.map(label).join(', ')}
        </Note>
      ) : null}
      {state.warnings.map((w) => (
        <Note key={w.code} title={t('warningTitle')} tone="warn">
          {t(`warning.${w.code}`, { refs: w.refs })}
        </Note>
      ))}

      <dl className="divide-y divide-border rounded-lg border border-border bg-card">
        {rows.map((r) => (
          <div key={r.key} className="grid gap-1 px-4 py-3 sm:grid-cols-3">
            <dt className="text-sm text-muted-foreground">{r.label}</dt>
            <dd className="text-sm break-words whitespace-pre-wrap text-foreground sm:col-span-2">
              {r.value}
              {r.was !== undefined ? (
                <span className="block text-xs font-medium text-amber-600 dark:text-amber-400">
                  {t('was', { value: r.was ?? '—' })}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>

      {entry.files.length > 0 || state.hidden_files > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">{t('files')}</h2>
          {state.hidden_files > 0 ? (
            <p className="text-sm text-muted-foreground">{t('filesHidden', { count: state.hidden_files })}</p>
          ) : null}
          <ul className="flex flex-wrap gap-3">
            {entry.files.map((f) => (
              <li key={f.id}>
                <a
                  href={`/api/ims/files/${f.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-36 overflow-hidden rounded-lg border border-border bg-card hover:border-primary"
                >
                  {f.mime_type === 'application/pdf' ? (
                    <span className="flex h-28 items-center justify-center">
                      <FileText className="size-8 text-muted-foreground" aria-hidden />
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- private file, must not go through the image cache
                    <img src={`/api/ims/files/${f.id}`} alt={f.file_name} className="h-28 w-full object-cover" />
                  )}
                  <span className="block truncate px-2 py-1 text-xs text-muted-foreground">{label(f.field_key)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {state.can_approve ? (
          <>
            <Button onClick={() => act('approve')} disabled={busy}>
              {t('action.approve')}
            </Button>
            <Button variant="destructive" onClick={() => setDialog('reject')} disabled={busy}>
              {t('action.reject')}
            </Button>
          </>
        ) : null}
        {state.can_edit ? (
          <>
            <Button onClick={() => act('submit')} disabled={busy || state.missing.length > 0}>
              {t('action.submit')}
            </Button>
            <Link href={`/entries/${id}/edit`} className={buttonVariants({ variant: 'outline' })}>
              {t('action.edit')}
            </Link>
          </>
        ) : null}
        {state.can_withdraw ? (
          <Button variant="outline" onClick={() => act('withdraw')} disabled={busy}>
            {t('action.withdraw')}
          </Button>
        ) : null}
        {state.can_correct ? (
          <>
            <Button variant="outline" onClick={() => setDialog('correct')} disabled={busy}>
              {t('action.correct')}
            </Button>
            <Button variant="outline" onClick={() => setDialog('void')} disabled={busy}>
              {t('action.void')}
            </Button>
          </>
        ) : null}
        {state.can_cancel ? (
          <Button variant="ghost" onClick={() => window.confirm(t('cancelConfirm', { ref: entry.ref })) && act('cancel')} disabled={busy}>
            {t('action.cancel')}
          </Button>
        ) : null}
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t('history')}</h2>
        <ol className="space-y-1 text-sm text-muted-foreground">
          <li>{t('event.logged', { name: entry.created_by_name, date: formatDateTime(entry.created_at) })}</li>
          {entry.decisions.map((d) => (
            <li key={`${d.revision}-${d.staff_name}-${d.created_at}`}>
              {t(d.approved ? 'event.approved' : 'event.rejected', {
                name: d.staff_name,
                date: formatDateTime(d.created_at),
              })}
              {d.reason ? `: ${d.reason}` : null}
            </li>
          ))}
          {entry.status === 'pending' ? (
            <li>{t('event.waiting', { done: approvals, needed: entry.required_approvals ?? 0 })}</li>
          ) : null}
        </ol>
      </section>

      {dialog ? (
        <ReasonDialog
          title={t(`dialog.${dialog}.title`, { ref: entry.ref })}
          description={t(`dialog.${dialog}.description`)}
          confirmLabel={t(`dialog.${dialog}.confirm`)}
          destructive={dialog !== 'correct'}
          onConfirm={(reason) => act(dialog, reason)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

function Note({ title, tone, children }: { title: string; tone?: 'bad' | 'warn'; children: ReactNode }) {
  const color =
    tone === 'bad'
      ? 'border-destructive/40 bg-destructive/10'
      : tone === 'warn'
        ? 'border-amber-500/40 bg-amber-500/10'
        : 'border-border bg-card';
  return (
    <div className={`flex gap-3 rounded-lg border px-4 py-3 text-sm ${color}`}>
      {tone ? <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> : null}
      <div className="min-w-0">
        <p className="font-medium text-foreground">{title}</p>
        <p className="break-words whitespace-pre-wrap text-foreground">{children}</p>
      </div>
    </div>
  );
}
