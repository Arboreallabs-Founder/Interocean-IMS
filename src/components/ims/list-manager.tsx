'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { SettingsPanelHead } from '@/components/settings/settings-panel-head';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { ListItem, ListName } from '@/lib/ims/types';

type TextKey = 'phone' | 'gstin' | 'address' | 'notes';

const TEXT_FIELDS: Record<ListName, TextKey[]> = {
  locations: [],
  grades: ['notes'],
  clients: ['phone', 'gstin', 'address', 'notes'],
  suppliers: ['phone', 'gstin', 'address', 'notes'],
};

type Draft = { name: string; kind: 'port' | 'warehouse'; is_active: boolean } & Record<TextKey, string>;

const toDraft = (item: ListItem | null): Draft => ({
  name: item?.name ?? '',
  kind: item?.kind ?? 'port',
  is_active: item?.is_active ?? true,
  phone: item?.phone ?? '',
  gstin: item?.gstin ?? '',
  address: item?.address ?? '',
  notes: item?.notes ?? '',
});

/** Add, edit and deactivate locations, grades, clients or suppliers. */
export function ListManager({ list, canEdit }: { list: ListName; canEdit: boolean }) {
  const t = useTranslations('Ims.lists');
  const tc = useTranslations('Ims.common');
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ item: ListItem | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const { items } = await imsFetch<{ items: ListItem[] }>(`/api/ims/lists/${list}`);
      setItems(items);
      setFailed(false);
    } catch (err) {
      setFailed(true);
      toast.error(errorMessage(err));
    }
  }, [list]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    void load();
  }, [load]);

  const query = search.trim().toLowerCase();
  const shown = (items ?? []).filter(
    (i) => !query || i.name.toLowerCase().includes(query) || i.phone?.includes(query),
  );

  return (
    <section>
      <SettingsPanelHead
        title={t(`${list}.title`)}
        description={t(`${list}.description`)}
        action={
          canEdit ? (
            <Button onClick={() => setEditing({ item: null })}>
              <Plus className="size-4" />
              {t(`${list}.add`)}
            </Button>
          ) : null
        }
      />

      {items && items.length > 8 ? (
        <Input
          className="mb-3 max-w-sm"
          placeholder={tc('search')}
          aria-label={tc('search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      ) : null}

      {items === null ? (
        failed ? (
          <Button variant="outline" onClick={() => void load()}>
            {tc('retry')}
          </Button>
        ) : (
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={tc('loading')} />
        )
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
          {query ? tc('noMatches') : t(`${list}.empty`)}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {shown.map((item) => (
            <li key={item.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {item.kind
                    ? t(`kind.${item.kind}`)
                    : [item.phone, item.gstin, item.notes].filter(Boolean).join(' · ')}
                </p>
              </div>
              {!item.is_active ? <Badge variant="outline">{tc('inactive')}</Badge> : null}
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tc('editNamed', { name: item.name })}
                  onClick={() => setEditing({ item })}
                >
                  <Pencil className="size-4" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <ItemDialog
          list={list}
          item={editing.item}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}
    </section>
  );
}

function ItemDialog({
  list,
  item,
  onClose,
  onSaved,
}: {
  list: ListName;
  item: ListItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Ims.lists');
  const tc = useTranslations('Ims.common');
  const [draft, setDraft] = useState(() => toDraft(item));
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const body: Record<string, unknown> = { name: draft.name, is_active: draft.is_active };
    if (list === 'locations') body.kind = draft.kind;
    for (const key of TEXT_FIELDS[list]) body[key] = draft[key];
    try {
      await imsFetch(
        item ? `/api/ims/lists/${list}/${item.id}` : `/api/ims/lists/${list}`,
        item ? 'PATCH' : 'POST',
        body,
      );
      toast.success(tc('saved'));
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{item ? tc('editNamed', { name: item.name }) : t(`${list}.add`)}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="ims-item-name">{tc('name')}</Label>
            <Input
              id="ims-item-name"
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              maxLength={list === 'locations' || list === 'grades' ? 100 : 200}
              required
              autoFocus
            />
          </div>
          {list === 'locations' ? (
            <div className="space-y-2">
              <Label>{t('kindLabel')}</Label>
              <Select
                value={draft.kind}
                onValueChange={(v) => v && set({ kind: v as 'port' | 'warehouse' })}
              >
                <SelectTrigger className="w-full" aria-label={t('kindLabel')}>
                  <SelectValue>{t(`kind.${draft.kind}`)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="port">{t('kind.port')}</SelectItem>
                  <SelectItem value="warehouse">{t('kind.warehouse')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {TEXT_FIELDS[list].map((key) => (
            <div key={key} className="space-y-2">
              <Label htmlFor={`ims-item-${key}`}>{t(`field.${key}`)}</Label>
              {key === 'address' || key === 'notes' ? (
                <Textarea
                  id={`ims-item-${key}`}
                  rows={2}
                  maxLength={1000}
                  value={draft[key]}
                  onChange={(e) => set({ [key]: e.target.value })}
                />
              ) : (
                <Input
                  id={`ims-item-${key}`}
                  maxLength={30}
                  value={draft[key]}
                  onChange={(e) => set({ [key]: e.target.value })}
                />
              )}
            </div>
          ))}
          {item ? (
            <label className="flex items-center justify-between gap-4 text-sm">
              <span>
                {tc('active')}
                <span className="block text-xs text-muted-foreground">{t('activeHint')}</span>
              </span>
              <Switch checked={draft.is_active} onCheckedChange={(v) => set({ is_active: v })} />
            </label>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {tc('cancel')}
            </Button>
            <Button type="submit" disabled={saving || !draft.name.trim()}>
              {saving ? tc('saving') : tc('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
