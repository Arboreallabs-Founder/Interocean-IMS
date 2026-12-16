'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { ListManager } from '@/components/ims/list-manager';
import { NoAccess } from '@/components/ims/no-access';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useImsAccess } from '@/hooks/use-ims-access';

export default function ClientsPage() {
  const t = useTranslations('Ims.lists');
  const { loading, can } = useImsAccess();
  const [list, setList] = useState<'clients' | 'suppliers'>('clients');

  if (loading) return null;
  const canEdit = can('parties.edit');
  if (!canEdit && !can('parties.view')) return <NoAccess />;

  return (
    <div className="mx-auto max-w-4xl">
      <Tabs value={list} onValueChange={(v) => setList(v as 'clients' | 'suppliers')}>
        <TabsList className="mb-5">
          <TabsTrigger value="clients">{t('clients.title')}</TabsTrigger>
          <TabsTrigger value="suppliers">{t('suppliers.title')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {/* Remount per list so one list's rows never show under the other's title. */}
      <ListManager key={list} list={list} canEdit={canEdit} />
    </div>
  );
}
