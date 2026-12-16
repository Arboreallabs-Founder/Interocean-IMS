'use client';

import { use, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

import { PurchaseForm } from '@/components/ims/purchase-form';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { EntryDetail } from '@/lib/ims/entry-types';

export default function EditEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations('Ims.entry');
  const [entry, setEntry] = useState<EntryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    imsFetch<{ entry: EntryDetail }>(`/api/ims/entries/${id}`)
      .then((r) => {
        if (!cancelled) setEntry(r.entry);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!entry) return null;
  if (!entry.state.can_edit) return <p className="text-sm text-muted-foreground">{t('cannotEdit')}</p>;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('editTitle', { ref: entry.ref })}</h1>
      <PurchaseForm entry={entry} />
    </div>
  );
}
