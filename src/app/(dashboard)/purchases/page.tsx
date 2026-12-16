'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { EntryList } from '@/components/ims/entry-list';
import { NoAccess } from '@/components/ims/no-access';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useImsAccess } from '@/hooks/use-ims-access';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import { ENTRY_STATUSES, type EntryStatus, type EntrySummary } from '@/lib/ims/entry-types';

const ALL = 'all';

export default function PurchasesPage() {
  const t = useTranslations('Ims.purchases');
  const ts = useTranslations('Ims.entry.status');
  const tc = useTranslations('Ims.common');
  const { loading, can } = useImsAccess();
  const allowed =
    can('purchases.view') || can('purchases.log') || can('purchases.approve') || can('purchases.correct');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<EntryStatus | typeof ALL>(ALL);
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<EntrySummary[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    const params = new URLSearchParams({ q: search, offset: String(offset) });
    if (status !== ALL) params.set('status', status);
    // Wait for a pause in typing before searching.
    const timer = setTimeout(() => {
      imsFetch<{ items: EntrySummary[]; has_more: boolean }>(`/api/ims/purchases?${params}`)
        .then((r) => {
          if (cancelled) return;
          setItems((old) => (offset ? [...(old ?? []), ...r.items] : r.items));
          setHasMore(r.has_more);
          setError(null);
        })
        .catch((err) => {
          if (!cancelled) setError(errorMessage(err));
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [allowed, search, status, offset]);

  if (loading) return null;
  if (!allowed) return <NoAccess />;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
        </div>
        {can('purchases.log') ? (
          <Link href="/purchases/new" className={buttonVariants()}>
            <Plus /> {t('add')}
          </Link>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Input
          className="min-w-48 flex-1"
          placeholder={t('search')}
          aria-label={t('search')}
          value={search}
          maxLength={100}
          onChange={(e) => {
            setOffset(0);
            setSearch(e.target.value);
          }}
        />
        <Select
          value={status}
          onValueChange={(v) => {
            setOffset(0);
            setStatus((v as EntryStatus) ?? ALL);
          }}
        >
          <SelectTrigger className="w-48" aria-label={t('statusFilter')}>
            <SelectValue>{status === ALL ? t('allStatuses') : ts(status)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('allStatuses')}</SelectItem>
            {ENTRY_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {ts(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !items ? (
        <p className="text-sm text-muted-foreground">{tc('loading')}…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{search || status !== ALL ? tc('noMatches') : t('empty')}</p>
      ) : (
        <EntryList items={items} />
      )}
      {hasMore && items ? (
        <Button variant="outline" onClick={() => setOffset(items.length)}>
          {t('more')}
        </Button>
      ) : null}
    </div>
  );
}
