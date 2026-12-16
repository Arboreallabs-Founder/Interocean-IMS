'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronRight, Circle } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useImsAccess } from '@/hooks/use-ims-access';
import { imsFetch } from '@/lib/ims/client';
import { PERMISSION_GROUPS, permissionMessageKey } from '@/lib/ims/permissions';
import type { ListItem, StaffMember } from '@/lib/ims/types';

const STEPS = [
  { id: 'locations', href: '/settings?tab=locations' },
  { id: 'grades', href: '/settings?tab=grades' },
  { id: 'clients', href: '/clients' },
  { id: 'users', href: '/users' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

/** Until stock arrives in phase 2: setup steps for admins, own access for everyone else. */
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
      ) : isAdmin ? (
        <SetupSteps />
      ) : (
        <MyPermissions />
      )}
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

  return (
    <>
      <p className="mt-2 text-sm text-muted-foreground">{t('setupIntro')}</p>
      <ul className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
        {STEPS.map(({ id, href }) => (
          <li key={id}>
            <Link href={href} className="flex items-center gap-3 px-4 py-4 hover:bg-muted">
              {done?.[id] ? (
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
      <p className="mt-2 text-sm text-muted-foreground">{t('yourPermissions')}</p>
      <dl className="mt-6 divide-y divide-border rounded-lg border border-border bg-card">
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
