'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import type { EntryStatus, EntrySummary } from '@/lib/ims/entry-types';
import { formatChange, formatDateTime, formatWeight } from '@/lib/ims/format';

const VARIANT: Record<EntryStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  draft: 'outline',
  pending: 'default',
  approved: 'secondary',
  rejected: 'destructive',
  cancelled: 'outline',
  corrected: 'outline',
};

export function StatusBadge({ status }: { status: EntryStatus }) {
  const t = useTranslations('Ims.entry.status');
  return <Badge variant={VARIANT[status]}>{t(status)}</Badge>;
}

export function EntryList({ items }: { items: EntrySummary[] }) {
  const t = useTranslations('Ims.entry');
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {items.map((e) => {
        const kind = e.is_void ? 'void' : e.is_correction ? 'correction' : e.process === 'adjustment' ? 'adjustment' : null;
        const weight =
          e.weight_kg === null ? null : e.process === 'adjustment' ? formatChange(e.weight_kg) : formatWeight(e.weight_kg);
        return (
          <li key={e.id}>
            <Link href={`/entries/${e.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
                  {e.ref}
                  {e.boat_name ? <span className="truncate">{e.boat_name}</span> : null}
                  <StatusBadge status={e.status} />
                  {kind ? <Badge variant="outline">{t(`kind.${kind}`)}</Badge> : null}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {[weight, e.grade, e.location].filter(Boolean).join(' · ') || t('noDetails')}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t('loggedBy', { name: e.created_by_name, date: formatDateTime(e.submitted_at ?? e.created_at) })}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
