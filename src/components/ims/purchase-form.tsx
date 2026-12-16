'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { WeightInput, type WeightDraft } from '@/components/ims/weight-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, ImsError, imsFetch } from '@/lib/ims/client';
import {
  FILE_TYPES,
  MAX_FILE_BYTES,
  type EntryDetail,
  type EntryFile,
  type EntryValue,
  type PurchaseOptions,
  type ReferenceKey,
} from '@/lib/ims/entry-types';
import { parseAmount, parseWeight, toLocalInput } from '@/lib/ims/format';
import type { EntryField } from '@/lib/ims/types';

const NONE = 'none';

interface Draft {
  text: Record<string, string>;
  weights: Record<string, WeightDraft>;
}

function toDraft(fields: EntryField[], entry: EntryDetail | null): Draft {
  const draft: Draft = { text: {}, weights: {} };
  for (const f of fields) {
    const value = f.field_type === 'money' ? entry?.prices[f.key] : entry?.values[f.key];
    if (f.field_type === 'weight') draft.weights[f.key] = { text: value ? String(value) : '', unit: 'kg' };
    else if (f.key === 'entry_date') {
      // A new purchase starts with the time now, which is nearly always right.
      draft.text[f.key] = value ? toLocalInput(String(value)) : entry ? '' : toLocalInput(new Date());
    } else draft.text[f.key] = value === null || value === undefined ? '' : String(value);
  }
  return draft;
}

/** Log a purchase, or change one that has not been approved. The inputs follow the admin's field settings. */
export function PurchaseForm({ entry }: { entry: EntryDetail | null }) {
  const t = useTranslations('Ims.entry');
  const tc = useTranslations('Ims.common');
  const router = useRouter();
  const [form, setForm] = useState<{ fields: EntryField[]; options: PurchaseOptions } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    imsFetch<{ fields: EntryField[]; options: PurchaseOptions }>('/api/ims/purchases/form')
      .then((data) => {
        if (!cancelled) setForm({ ...data, fields: data.fields.filter((f) => f.requirement !== 'off') });
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadError) return <p className="text-sm text-destructive">{loadError}</p>;
  if (!form) return <p className="text-sm text-muted-foreground">{tc('loading')}…</p>;
  if (form.options.to_location.length === 0 || form.options.grade.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('setupFirst')}</p>;
  }
  return <Fields {...form} entry={entry} onDone={(id) => router.push(`/entries/${id}`)} />;
}

function Fields({
  fields,
  options,
  entry,
  onDone,
}: {
  fields: EntryField[];
  options: PurchaseOptions;
  entry: EntryDetail | null;
  onDone: (id: string) => void;
}) {
  const t = useTranslations('Ims.entry');
  const tc = useTranslations('Ims.common');
  const router = useRouter();
  const [draft, setDraft] = useState(() => toDraft(fields, entry));
  // Set once the draft exists, so trying again after a failed upload does not log it twice.
  const [savedId, setSavedId] = useState(entry?.id ?? null);
  const [files, setFiles] = useState<EntryFile[]>(entry?.files ?? []);
  const [newFiles, setNewFiles] = useState<{ key: string; file: File }[]>([]);
  const [badField, setBadField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setText = (key: string, value: string) => {
    setBadField(null);
    setDraft((d) => ({ ...d, text: { ...d.text, [key]: value } }));
  };

  const pickFiles = (key: string, picked: FileList | null) => {
    const list = [...(picked ?? [])];
    const good = list.filter((f) => f.size <= MAX_FILE_BYTES && (FILE_TYPES as readonly string[]).includes(f.type));
    if (good.length < list.length) toast.error(t('fileRefused'));
    setNewFiles((n) => [...n, ...good.map((file) => ({ key, file }))]);
  };

  const removeFile = async (file: EntryFile) => {
    try {
      await imsFetch(`/api/ims/files/${file.id}`, 'DELETE');
      setFiles((list) => list.filter((f) => f.id !== file.id));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const values: Record<string, EntryValue> = {};
    const prices: Record<string, EntryValue> = {};
    for (const f of fields) {
      const text = draft.text[f.key] ?? '';
      let value: EntryValue | undefined;
      if (f.field_type === 'photo') continue;
      if (f.field_type === 'weight') value = parseWeight(draft.weights[f.key].text, draft.weights[f.key].unit);
      else if (f.field_type === 'number' || f.field_type === 'money') value = parseAmount(text);
      else if (f.key === 'entry_date') value = text ? new Date(text).toISOString() : null;
      else value = text.trim() || null;
      if (value === undefined) {
        setBadField(f.key);
        toast.error(t('checkField', { name: f.label }));
        return;
      }
      if (f.field_type !== 'money') values[f.key] = value;
      // A price the person may not see stays as it is unless they type a new one.
      else if (value !== null || !entry?.state.hidden_prices.includes(f.key)) prices[f.key] = value;
    }

    setSaving(true);
    try {
      const { id } = await imsFetch<{ id: string }>(
        savedId ? `/api/ims/entries/${savedId}` : '/api/ims/purchases',
        savedId ? 'PUT' : 'POST',
        { values, prices },
      );
      setSavedId(id);
      for (const item of newFiles) {
        const body = new FormData();
        body.set('field_key', item.key);
        body.set('file', item.file);
        const saved = await imsFetch<{ id: string }>(`/api/ims/entries/${id}/files`, 'POST', body);
        setNewFiles((n) => n.filter((x) => x !== item));
        setFiles((list) => [
          ...list,
          { id: saved.id, field_key: item.key, file_name: item.file.name, mime_type: item.file.type },
        ]);
      }
      onDone(id);
    } catch (err) {
      if (err instanceof ImsError && err.field) {
        setBadField(err.field);
        toast.error(t('checkField', { name: fields.find((f) => f.key === err.field)?.label ?? err.field }));
      } else toast.error(errorMessage(err));
      setSaving(false);
    }
  };

  const input = (f: EntryField) => {
    const id = `ims-${f.key}`;
    const invalid = badField === f.key || undefined;
    const text = draft.text[f.key] ?? '';
    switch (f.field_type) {
      case 'weight':
        return (
          <WeightInput
            id={id}
            invalid={invalid}
            value={draft.weights[f.key]}
            onChange={(w) => {
              setBadField(null);
              setDraft((d) => ({ ...d, weights: { ...d.weights, [f.key]: w } }));
            }}
          />
        );
      case 'reference':
      case 'choice': {
        const choices =
          f.field_type === 'choice'
            ? f.choices.map((c) => ({ id: c, name: c }))
            : [...(options[f.key as ReferenceKey] ?? [])];
        // Keep showing a choice that has since been switched off.
        if (f.field_type === 'reference' && text && !choices.some((c) => c.id === text)) {
          const names = { to_location: entry?.state.location, grade: entry?.state.grade, supplier: entry?.state.supplier };
          choices.push({ id: text, name: names[f.key as ReferenceKey] ?? text });
        }
        return (
          <Select value={text || NONE} onValueChange={(v) => setText(f.key, !v || v === NONE ? '' : v)}>
            <SelectTrigger id={id} className="w-full" aria-label={f.label} aria-invalid={invalid}>
              <SelectValue>{choices.find((c) => c.id === text)?.name ?? t('choose')}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t('choose')}</SelectItem>
              {choices.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      }
      case 'photo':
        return (
          <div className="space-y-2">
            <Input
              id={id}
              type="file"
              multiple
              accept={FILE_TYPES.join(',')}
              onChange={(e) => {
                pickFiles(f.key, e.target.files);
                e.target.value = '';
              }}
            />
            <ul className="space-y-1">
              {files
                .filter((x) => x.field_key === f.key)
                .map((x) => (
                  <FileRow key={x.id} name={x.file_name} onRemove={() => removeFile(x)} />
                ))}
              {newFiles
                .filter((x) => x.key === f.key)
                .map((x, i) => (
                  <FileRow
                    key={`new-${i}`}
                    name={x.file.name}
                    onRemove={() => setNewFiles((n) => n.filter((y) => y !== x))}
                  />
                ))}
            </ul>
          </div>
        );
      case 'money':
        return (
          <>
            <Input
              id={id}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={invalid}
              value={text}
              onChange={(e) => setText(f.key, e.target.value)}
            />
            {entry?.state.hidden_prices.includes(f.key) ? (
              <p className="text-xs text-muted-foreground">{t('priceKept')}</p>
            ) : null}
          </>
        );
      default:
        if (f.key === 'notes') {
          return (
            <Textarea id={id} rows={3} maxLength={2000} value={text} onChange={(e) => setText(f.key, e.target.value)} />
          );
        }
        return (
          <Input
            id={id}
            type={f.key === 'entry_date' ? 'datetime-local' : f.field_type === 'date' ? 'date' : 'text'}
            inputMode={f.field_type === 'number' ? 'decimal' : undefined}
            autoComplete="off"
            maxLength={200}
            aria-invalid={invalid}
            value={text}
            onChange={(e) => setText(f.key, e.target.value)}
          />
        );
    }
  };

  return (
    <form onSubmit={save} className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.id} className={f.key === 'notes' || f.field_type === 'photo' ? 'space-y-2 sm:col-span-2' : 'space-y-2'}>
            <Label htmlFor={`ims-${f.key}`}>
              {f.key === 'purchase_price' ? t('pricePerTonne', { label: f.label }) : f.label}
              {f.requirement === 'required' ? null : (
                <span className="font-normal text-muted-foreground">{t('optional')}</span>
              )}
            </Label>
            {input(f)}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving}>
          {saving ? tc('saving') : t('continue')}
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={() => router.back()}>
          {tc('cancel')}
        </Button>
        <p className="text-xs text-muted-foreground">{t('continueHint')}</p>
      </div>
    </form>
  );
}

function FileRow({ name, onRemove }: { name: string; onRemove: () => void }) {
  const t = useTranslations('Ims.entry');
  return (
    <li className="flex items-center gap-2 text-sm text-foreground">
      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('removeFile', { name })} onClick={onRemove}>
        <X />
      </Button>
    </li>
  );
}
