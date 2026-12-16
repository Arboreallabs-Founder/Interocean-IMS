'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { SettingsPanelHead } from '@/components/settings/settings-panel-head';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import {
  CUSTOM_FIELD_TYPES,
  PROCESSES,
  REQUIREMENTS,
  type CustomFieldType,
  type EntryField,
  type Process,
  type Requirement,
} from '@/lib/ims/types';

/** Which details each kind of entry asks for. */
export function EntryFieldsPanel() {
  const t = useTranslations('Ims.fields');
  const tc = useTranslations('Ims.common');
  const tp = useTranslations('Ims.process');
  const [fields, setFields] = useState<EntryField[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [process, setProcess] = useState<Process>('purchase');
  const [editing, setEditing] = useState<{ field: EntryField | null } | null>(null);

  const load = useCallback(async () => {
    try {
      const { fields } = await imsFetch<{ fields: EntryField[] }>('/api/ims/fields');
      setFields(fields);
      setFailed(false);
    } catch (err) {
      setFailed(true);
      toast.error(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    void load();
  }, [load]);

  const setRequirement = async (field: EntryField, requirement: Requirement) => {
    const apply = (value: Requirement) =>
      setFields((all) => all?.map((f) => (f.id === field.id ? { ...f, requirement: value } : f)) ?? null);
    apply(requirement);
    try {
      await imsFetch(`/api/ims/fields/${field.id}`, 'PATCH', { requirement });
    } catch (err) {
      apply(field.requirement);
      toast.error(errorMessage(err));
    }
  };

  const remove = async (field: EntryField) => {
    if (!window.confirm(t('deleteConfirm', { name: field.label }))) return;
    try {
      await imsFetch(`/api/ims/fields/${field.id}`, 'DELETE');
      setFields((all) => all?.filter((f) => f.id !== field.id) ?? null);
      toast.success(t('deleted'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <section>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        action={
          <Button onClick={() => setEditing({ field: null })}>
            <Plus className="size-4" />
            {t('add')}
          </Button>
        }
      />
      <Tabs value={process} onValueChange={(v) => setProcess(v as Process)}>
        <TabsList className="mb-4 max-w-full overflow-x-auto">
          {PROCESSES.map((p) => (
            <TabsTrigger key={p} value={p}>
              {tp(p)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {fields === null ? (
        failed ? (
          <Button variant="outline" onClick={() => void load()}>
            {tc('retry')}
          </Button>
        ) : (
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={tc('loading')} />
        )
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {fields
            .filter((f) => f.process === process)
            .map((field) => (
              <li key={field.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-sm font-medium text-foreground">{field.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      t(`type.${field.field_type}`),
                      field.applies_when === 'always' ? null : t(`when.${field.applies_when}`),
                      field.ai_hint ? t('hintShown', { hint: field.ai_hint }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {field.is_locked ? (
                  <span
                    className="flex w-36 items-center gap-1.5 text-xs text-muted-foreground"
                    title={t('lockedHint')}
                  >
                    <Lock className="size-3.5 shrink-0" />
                    {t('locked')}
                  </span>
                ) : (
                  <Select
                    value={field.requirement}
                    onValueChange={(v) => v && void setRequirement(field, v as Requirement)}
                  >
                    <SelectTrigger className="w-36" aria-label={t('requirementFor', { name: field.label })}>
                      <SelectValue>{t(`requirement.${field.requirement}`)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {REQUIREMENTS.map((r) => (
                        <SelectItem key={r} value={r}>
                          {t(`requirement.${r}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tc('editNamed', { name: field.label })}
                  onClick={() => setEditing({ field })}
                >
                  <Pencil className="size-4" />
                </Button>
                {field.is_system ? (
                  <span className="size-9 max-sm:hidden" />
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('deleteNamed', { name: field.label })}
                    onClick={() => void remove(field)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
        </ul>
      )}

      {editing ? (
        <FieldDialog
          field={editing.field}
          process={process}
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

function FieldDialog({
  field,
  process,
  onClose,
  onSaved,
}: {
  field: EntryField | null;
  process: Process;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Ims.fields');
  const tc = useTranslations('Ims.common');
  const tp = useTranslations('Ims.process');
  const [label, setLabel] = useState(field?.label ?? '');
  const [hint, setHint] = useState(field?.ai_hint ?? '');
  const [type, setType] = useState<CustomFieldType>('text');
  const [requirement, setRequirement] = useState<Requirement>('optional');
  const [choices, setChoices] = useState(field?.choices.join('\n') ?? '');
  const [saving, setSaving] = useState(false);
  // The built-in Route choices decide where stock goes, so only their label can change.
  const showChoices = field ? field.field_type === 'choice' && !field.is_system : type === 'choice';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const shared = {
      label,
      ai_hint: hint,
      ...(showChoices ? { choices: choices.split('\n') } : {}),
    };
    try {
      if (field) await imsFetch(`/api/ims/fields/${field.id}`, 'PATCH', shared);
      else await imsFetch('/api/ims/fields', 'POST', { ...shared, process, field_type: type, requirement });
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
            <DialogTitle>
              {field ? tc('editNamed', { name: field.label }) : t('addTo', { process: tp(process) })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="ims-field-label">{tc('name')}</Label>
            <Input
              id="ims-field-label"
              value={label}
              maxLength={100}
              onChange={(e) => setLabel(e.target.value)}
              required
              autoFocus
            />
          </div>
          {field ? null : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t('typeLabel')}</Label>
                <Select value={type} onValueChange={(v) => v && setType(v as CustomFieldType)}>
                  <SelectTrigger className="w-full" aria-label={t('typeLabel')}>
                    <SelectValue>{t(`type.${type}`)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CUSTOM_FIELD_TYPES.map((x) => (
                      <SelectItem key={x} value={x}>
                        {t(`type.${x}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t('requirementLabel')}</Label>
                <Select value={requirement} onValueChange={(v) => v && setRequirement(v as Requirement)}>
                  <SelectTrigger className="w-full" aria-label={t('requirementLabel')}>
                    <SelectValue>{t(`requirement.${requirement}`)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {REQUIREMENTS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {t(`requirement.${r}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {showChoices ? (
            <div className="space-y-2">
              <Label htmlFor="ims-field-choices">{t('choicesLabel')}</Label>
              <Textarea
                id="ims-field-choices"
                rows={4}
                value={choices}
                onChange={(e) => setChoices(e.target.value)}
                required
              />
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="ims-field-hint">{t('hintLabel')}</Label>
            <Textarea
              id="ims-field-hint"
              rows={2}
              maxLength={500}
              placeholder={t('hintPlaceholder')}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {tc('cancel')}
            </Button>
            <Button type="submit" disabled={saving || !label.trim()}>
              {saving ? tc('saving') : tc('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
