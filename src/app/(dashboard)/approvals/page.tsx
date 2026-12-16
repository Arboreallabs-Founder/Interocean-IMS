'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

import { EntryList } from '@/components/ims/entry-list';
import { NoAccess } from '@/components/ims/no-access';
import { useImsAccess } from '@/hooks/use-ims-access';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { EntrySummary } from '@/lib/ims/entry-types';

export default function ApprovalsPage() {
  const t = useTranslations('Ims.waiting');
  const tc = useTranslations('Ims.common');
  const { loading, can } = useImsAccess();
  const allowed = can('purchases.approve') || can('stock.adjust');
  const [items, setItems] = useState<EntrySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    imsFetch<{ items: EntrySummary[] }>('/api/ims/approvals')
      .then((r) => {
        if (!cancelled) setItems(r.items);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [allowed]);

  if (loading) return null;
  if (!allowed) return <NoAccess />;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !items ? (
        <p className="text-sm text-muted-foreground">{tc('loading')}…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <EntryList items={items} />
      )}
    </div>
  );
}
