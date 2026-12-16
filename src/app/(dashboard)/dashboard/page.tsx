'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronRight, Circle } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { EntryList } from '@/components/ims/entry-list';
import { useImsAccess } from '@/hooks/use-ims-access';
import { imsFetch } from '@/lib/ims/client';
import type { EntrySummary, StockRow } from '@/lib/ims/entry-types';
import { formatWeight } from '@/lib/ims/format';
import { PERMISSION_GROUPS, permissionMessageKey } from '@/lib/ims/permissions';
import { groupStock } from '@/lib/ims/stock';
import type { ListItem, StaffMember } from '@/lib/ims/types';

const STEPS = [
  { id: 'locations', href: '/settings?tab=locations' },
  { id: 'grades', href: '/settings?tab=grades' },
  { id: 'clients', href: '/clients' },
  { id: 'users', href: '/users' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

export default function DashboardPage() {
  const t = useTranslations('Ims.home');
  const { access, loading, isAdmin } = useImsAccess();

  if (loading) return null;
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">
        {access ? t('welcome', { name: access.full_name }) : t('title')}
      </h1>
      {!access ? (
        <p className="mt-2 text-sm text-muted-foreground">{t('accessFailed')}</p>
      ) : !access.is_active ? (
        <p className="mt-2 text-sm text-muted-foreground">{t('deactivated')}</p>
      ) : (
        <>
          <Overview />
          {isAdmin ? <SetupSteps /> : <MyPermissions />}
        </>
      )}
    </div>
  );
}

interface HomeData {
  waiting: number;
  mine: EntrySummary[];
  /** Null when this person may not see stock. */
  stock: StockRow[] | null;
}

function Overview() {
  const t = useTranslations('Ims.home');
  const [data, setData] = useState<HomeData | null>(null);

  useEffect(() => {
    let cancelled = false;
    imsFetch<HomeData>('/api/ims/home')
      .then((r) => {
        if (!cancelled) setData(r);
      })
      .catch((err) => console.error('[dashboard] overview failed:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return null;
  return (
    <div className="mt-6 space-y-6">
      {data.waiting > 0 ? (
        <Link
          href="/approvals"
          className="flex items-center gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-sm font-medium text-foreground hover:bg-primary/15"
        >
          <span className="flex-1">{t('waiting', { count: data.waiting })}</span>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : null}
      {data.mine.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">{t('mine')}</h2>
          <EntryList items={data.mine} />
        </section>
      ) : null}
      {data.stock && data.stock.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">{t('stock')}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {groupStock(data.stock).map((location) => (
              <li key={location.id}>
                <Link href="/stock" className="block rounded-lg border border-border bg-card px-4 py-3 hover:bg-muted">
                  <span className="block text-sm text-muted-foreground">{location.name}</span>
                  <span className="block font-semibold text-foreground">{formatWeight(location.total)}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {location.grades.map((g) => `${g.name}: ${formatWeight(g.total)}`).join(' · ')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function SetupSteps() {
  const t = useTranslations('Ims.home');
  const [done, setDone] = useState<Record<StepId, boolean> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const hasActive = async (list: string) =>
      (await imsFetch<{ items: ListItem[] }>(`/api/ims/lists/${list}`)).items.some((i) => i.is_active);
    Promise.all([
      hasActive('locations'),
      hasActive('grades'),
      hasActive('clients'),
      imsFetch<{ staff: StaffMember[] }>('/api/ims/staff').then((r) => r.staff.length > 1),
    ])
      .then(([locations, grades, clients, users]) => {
        if (!cancelled) setDone({ locations, grades, clients, users });
      })
      .catch((err) => console.error('[dashboard] setup status failed:', err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Nothing to show once everything is set up.
  if (!done || STEPS.every(({ id }) => done[id])) return null;
  return (
    <>
      <p className="mt-6 text-sm text-muted-foreground">{t('setupIntro')}</p>
      <ul className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
        {STEPS.map(({ id, href }) => (
          <li key={id}>
            <Link href={href} className="flex items-center gap-3 px-4 py-4 hover:bg-muted">
              {done[id] ? (
                <CheckCircle2 className="size-5 shrink-0 text-primary" aria-label={t('done')} />
              ) : (
                <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className="flex-1">
                <span className="block text-sm font-medium text-foreground">{t(`step.${id}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`stepHint.${id}`)}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function MyPermissions() {
  const t = useTranslations('Ims.home');
  const tg = useTranslations('Ims.permissionGroup');
  const tp = useTranslations('Ims.permission');
  const { can } = useImsAccess();
  const groups = PERMISSION_GROUPS.map((g) => ({ id: g.id, keys: g.keys.filter((k) => can(k)) })).filter(
    (g) => g.keys.length > 0,
  );

  if (groups.length === 0) {
    return <p className="mt-2 text-sm text-muted-foreground">{t('noPermissions')}</p>;
  }
  return (
    <>
      <p className="mt-8 text-sm text-muted-foreground">{t('yourPermissions')}</p>
      <dl className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
        {groups.map((g) => (
          <div key={g.id} className="px-4 py-3">
            <dt className="text-sm font-medium text-foreground">{tg(g.id)}</dt>
            <dd className="text-sm text-muted-foreground">
              {g.keys.map((k) => tp(permissionMessageKey(k))).join(', ')}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
