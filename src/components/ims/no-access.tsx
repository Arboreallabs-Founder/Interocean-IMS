import { useTranslations } from 'next-intl';

export function NoAccess() {
  const t = useTranslations('Ims.common');
  return (
    <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
      {t('noAccess')}
    </p>
  );
}
