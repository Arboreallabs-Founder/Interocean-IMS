'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { errorMessage, imsFetch } from '@/lib/ims/client';
import { PERMISSION_GROUPS, permissionMessageKey, type Permission } from '@/lib/ims/permissions';
import type { ListItem, StaffMember } from '@/lib/ims/types';

/** Add someone, or change what they can do. */
export function StaffDialog({
  member,
  others,
  locations,
  onClose,
  onSaved,
}: {
  member: StaffMember | null;
  /** People whose permissions can be copied. */
  others: StaffMember[];
  locations: ListItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Ims.users');
  const tc = useTranslations('Ims.common');
  const tg = useTranslations('Ims.permissionGroup');
  const tp = useTranslations('Ims.permission');
  const [name, setName] = useState(member?.full_name ?? '');
  const [phone, setPhone] = useState(member?.phone ? `+${member.phone}` : '');
  const [isActive, setIsActive] = useState(member?.is_active ?? true);
  const [isAdmin, setIsAdmin] = useState(member?.is_admin ?? false);
  const [allLocations, setAllLocations] = useState(member?.all_locations ?? true);
  const [locationIds, setLocationIds] = useState(() => new Set(member?.location_ids));
  const [permissions, setPermissions] = useState(() => new Set<Permission>(member?.permissions));
  const [saving, setSaving] = useState(false);

  const toggled = <T,>(set: Set<T>, value: T, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(value);
    else next.delete(value);
    return next;
  };

  const copyFrom = (id: string | null) => {
    const source = others.find((o) => o.id === id);
    if (!source) return;
    setPermissions(new Set(source.permissions));
    setAllLocations(source.all_locations);
    setLocationIds(new Set(source.location_ids));
  };

  // Approving an amount you are not allowed to see is easy to set up by accident.
  const blindApprover =
    !isAdmin &&
    ((permissions.has('purchases.approve') && !permissions.has('prices.purchase')) ||
      (permissions.has('orders.approve') && !permissions.has('prices.sale')));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const body = {
      full_name: name,
      phone,
      is_active: isActive,
      is_admin: isAdmin,
      all_locations: allLocations,
      location_ids: [...locationIds],
      permissions: [...permissions],
    };
    try {
      if (member) await imsFetch(`/api/ims/staff/${member.id}`, 'PUT', body);
      else await imsFetch('/api/ims/staff', 'POST', body);
      toast.success(tc('saved'));
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{member ? tc('editNamed', { name: member.full_name }) : t('add')}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ims-staff-name">{tc('name')}</Label>
              <Input
                id="ims-staff-name"
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ims-staff-phone">{t('phone')}</Label>
              <Input
                id="ims-staff-phone"
                type="tel"
                value={phone}
                placeholder="+91 98123 45678"
                onChange={(e) => setPhone(e.target.value)}
                required={isActive && !member?.has_login}
              />
              <p className="text-xs text-muted-foreground">{t('phoneHint')}</p>
            </div>
          </div>

          <div className="divide-y divide-border rounded-lg border border-border">
            <ToggleRow
              label={tc('active')}
              hint={t('activeHint')}
              checked={isActive}
              disabled={isAdmin}
              onChange={setIsActive}
            />
            <ToggleRow
              label={t('admin')}
              hint={member?.is_owner ? t('ownerHint') : member?.has_login ? t('adminHint') : t('adminNeedsLogin')}
              checked={isAdmin}
              disabled={!member?.has_login || member.is_owner}
              onChange={(on) => {
                setIsAdmin(on);
                if (on) setIsActive(true);
              }}
            />
          </div>

          {isAdmin ? null : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h3 className="text-base font-semibold text-foreground">{t('permissions')}</h3>
                {others.length > 0 ? (
                  <Select value="" onValueChange={(v) => copyFrom(v)}>
                    <SelectTrigger className="w-56" aria-label={t('copyFrom')}>
                      <SelectValue>{t('copyFrom')}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {others.map((o) => (
                        <SelectItem key={o.id} value={o.id}>
                          {o.full_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
              </div>

              <div className="divide-y divide-border rounded-lg border border-border">
                {PERMISSION_GROUPS.map((group) => (
                  <fieldset key={group.id} className="px-4 py-3">
                    <legend className="float-left mb-2 w-full text-sm font-medium text-foreground">
                      {tg(group.id)}
                    </legend>
                    <div className="clear-both grid gap-x-6 gap-y-2 sm:grid-cols-2">
                      {group.keys.map((key) => (
                        <label key={key} className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                          {tp(permissionMessageKey(key))}
                          <Switch
                            checked={permissions.has(key)}
                            onCheckedChange={(on) => setPermissions((p) => toggled(p, key, on))}
                          />
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              {blindApprover ? (
                <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
                  {t('blindApprover')}
                </p>
              ) : null}

              <div className="rounded-lg border border-border">
                <ToggleRow
                  label={t('allLocations')}
                  hint={t('allLocationsHint')}
                  checked={allLocations}
                  onChange={setAllLocations}
                />
                {allLocations ? null : (
                  <div className="space-y-2 border-t border-border px-4 py-3">
                    {locations.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t('noLocations')}</p>
                    ) : (
                      locations.map((l) => (
                        <label key={l.id} className="flex items-center gap-2 text-sm text-foreground">
                          <Checkbox
                            checked={locationIds.has(l.id)}
                            onCheckedChange={(on) => setLocationIds((s) => toggled(s, l.id, on === true))}
                          />
                          {l.name}
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {tc('cancel')}
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? tc('saving') : tc('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
      <span className="text-foreground">
        {label}
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}
