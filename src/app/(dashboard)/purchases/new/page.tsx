'use client';

import { useTranslations } from 'next-intl';

import { NoAccess } from '@/components/ims/no-access';
import { PurchaseForm } from '@/components/ims/purchase-form';
import { useImsAccess } from '@/hooks/use-ims-access';

export default function NewPurchasePage() {
  const t = useTranslations('Ims.purchases');
  const { loading, can } = useImsAccess();

  if (loading) return null;
  if (!can('purchases.log')) return <NoAccess />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('add')}</h1>
      <PurchaseForm entry={null} />
    </div>
  );
}
