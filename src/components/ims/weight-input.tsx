'use client';

import { useTranslations } from 'next-intl';

import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatWeight, parseWeight, type WeightUnit } from '@/lib/ims/format';

export interface WeightDraft {
  text: string;
  unit: WeightUnit;
}

/** A weight in kg or tonnes. What was understood is shown underneath, so a wrong unit stands out. */
export function WeightInput({
  id,
  value,
  onChange,
  invalid,
}: {
  id: string;
  value: WeightDraft;
  onChange: (value: WeightDraft) => void;
  invalid?: boolean;
}) {
  const t = useTranslations('Ims.entry');
  const kg = parseWeight(value.text, value.unit);
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={value.text}
          aria-invalid={invalid || kg === undefined || undefined}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
        />
        <Select value={value.unit} onValueChange={(unit) => unit && onChange({ ...value, unit: unit as WeightUnit })}>
          <SelectTrigger className="w-28 shrink-0" aria-label={t('unit')}>
            <SelectValue>{t(`unitName.${value.unit}`)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="kg">{t('unitName.kg')}</SelectItem>
            <SelectItem value="t">{t('unitName.t')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {kg === undefined ? (
        <p className="text-xs text-destructive">{t('notANumber')}</p>
      ) : kg ? (
        <p className="text-xs text-muted-foreground">= {formatWeight(kg)}</p>
      ) : null}
    </div>
  );
}
