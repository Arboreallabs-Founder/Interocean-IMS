'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { EntryList } from '@/components/ims/entry-list';
import { NoAccess } from '@/components/ims/no-access';
import { ReasonDialog } from '@/components/ims/reason-dialog';
import { WeightInput, type WeightDraft } from '@/components/ims/weight-input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { announceEntryChange } from '@/hooks/use-waiting-count';
import { useImsAccess } from '@/hooks/use-ims-access';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { EntrySummary, StockMovement, StockRow } from '@/lib/ims/entry-types';
import { formatChange, formatDate, formatDateTime, formatWeight, parseWeight } from '@/lib/ims/format';
import { groupStock } from '@/lib/ims/stock';

export default function StockPage() {
  const t = useTranslations('Ims.stock');
  const tc = useTranslations('Ims.common');
  const { loading, can } = useImsAccess();
  const allowed = can('stock.view') || can('stock.adjust');
  const [data, setData] = useState<{ stock: StockRow[]; pending: EntrySummary[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<StockRow | null>(null);
  const [history, setHistory] = useState<StockRow | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await imsFetch('/api/ims/stock'));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request, not during the effect
    if (allowed) void load();
  }, [allowed, load]);

  if (loading) return null;
  if (!allowed) return <NoAccess />;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!data && !error ? <p className="text-sm text-muted-foreground">{tc('loading')}…</p> : null}
      {data?.stock.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : null}

      {data && data.pending.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">{t('pending')}</h2>
          <EntryList items={data.pending} />
        </section>
      ) : null}

      {groupStock(data?.stock ?? []).map((location) => (
        <section key={location.id} className="rounded-lg border border-border bg-card">
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="font-semibold text-foreground">{location.name}</h2>
            <p className="text-sm font-medium text-foreground">{formatWeight(location.total)}</p>
          </header>
          {location.grades.map((grade) => (
            <div key={grade.id} className="border-b border-border px-4 py-3 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium text-foreground">{grade.name}</h3>
                <p className="text-sm text-foreground">{formatWeight(grade.total)}</p>
              </div>
              <ul className="mt-2 space-y-2">
                {grade.lots.map((lot) => (
                  <li key={lot.lot_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span className="min-w-40 flex-1">
                      {lot.boat_name ?? lot.lot_ref}
                      <span className="block text-xs">
                        {t('lotLine', { ref: lot.lot_ref, date: formatDate(lot.received_at) })}
                      </span>
                    </span>
                    <span>{formatWeight(lot.weight_kg)}</span>
                    <Button variant="ghost" size="sm" onClick={() => setHistory(lot)}>
                      {t('history')}
                    </Button>
                    {can('stock.adjust') ? (
                      <Button variant="outline" size="sm" onClick={() => setAdjusting(lot)}>
                        {t('adjust')}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}

      {adjusting ? (
        <AdjustDialog
          lot={adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={() => {
            setAdjusting(null);
            void load();
          }}
        />
      ) : null}
      {history ? <HistoryDialog lot={history} onClose={() => setHistory(null)} /> : null}
    </div>
  );
}

function AdjustDialog({ lot, onClose, onSaved }: { lot: StockRow; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('Ims.stock');
  const [weight, setWeight] = useState<WeightDraft>({ text: '', unit: 'kg' });
  const counted = parseWeight(weight.text, weight.unit);

  const save = async (reason: string) => {
    if (typeof counted !== 'number') {
      toast.error(t('countNeeded'));
      return false;
    }
    try {
      await imsFetch('/api/ims/stock', 'POST', {
        lot_id: lot.lot_id,
        location_id: lot.location_id,
        counted_kg: counted,
        reason,
      });
      announceEntryChange();
      toast.success(t('adjustSent'));
      onSaved();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  };

  return (
    <ReasonDialog
      title={t('adjustTitle', { lot: [lot.lot_ref, lot.boat_name].filter(Boolean).join(' · ') })}
      description={t('adjustDescription', { location: lot.location, weight: formatWeight(lot.weight_kg) })}
      confirmLabel={t('adjustConfirm')}
      onConfirm={save}
      onClose={onClose}
    >
      <div className="space-y-2">
        <Label htmlFor="ims-counted">{t('counted')}</Label>
        <WeightInput id="ims-counted" value={weight} onChange={setWeight} />
        {typeof counted === 'number' && counted !== lot.weight_kg ? (
          <p className="text-sm text-foreground">{t('change', { change: formatChange(counted - lot.weight_kg) })}</p>
        ) : null}
      </div>
    </ReasonDialog>
  );
}

function HistoryDialog({ lot, onClose }: { lot: StockRow; onClose: () => void }) {
  const t = useTranslations('Ims.stock');
  const tc = useTranslations('Ims.common');
  const [movements, setMovements] = useState<StockMovement[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    imsFetch<{ movements: StockMovement[] }>(
      `/api/ims/stock/movements?lot=${lot.lot_id}&location=${lot.location_id}`,
    )
      .then((r) => {
        if (!cancelled) setMovements(r.movements);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [lot]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t('historyTitle', { lot: [lot.lot_ref, lot.boat_name].filter(Boolean).join(' · '), location: lot.location })}
          </DialogTitle>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {!movements && !error ? <p className="text-sm text-muted-foreground">{tc('loading')}…</p> : null}
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {movements?.map((m) => (
            <li key={m.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
              <span className="text-foreground">
                {t(`movement.${m.kind}`)}
                {m.ref ? (
                  <>
                    {' '}
                    <Link href={`/entries/${m.entry_id}`} className="text-primary hover:underline">
                      {m.ref}
                    </Link>
                  </>
                ) : null}
                <span className="block text-xs text-muted-foreground">{formatDateTime(m.created_at)}</span>
              </span>
              <span className="text-right text-foreground">{formatChange(m.weight_kg)}</span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
