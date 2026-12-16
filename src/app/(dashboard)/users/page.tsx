'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Loader2, Pencil, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { NoAccess } from '@/components/ims/no-access';
import { StaffDialog } from '@/components/ims/staff-dialog';
import { SettingsPanelHead } from '@/components/settings/settings-panel-head';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useImsAccess } from '@/hooks/use-ims-access';
import { errorMessage, imsFetch } from '@/lib/ims/client';
import type { ListItem, StaffMember } from '@/lib/ims/types';

export default function UsersPage() {
  const { loading, isAdmin } = useImsAccess();
  if (loading) return null;
  return isAdmin ? <Users /> : <NoAccess />;
}

function Users() {
  const t = useTranslations('Ims.users');
  const tc = useTranslations('Ims.common');
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [locations, setLocations] = useState<ListItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<{ member: StaffMember | null } | null>(null);
  const [inviting, setInviting] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ name: string; url: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [staffRes, locationRes] = await Promise.all([
        imsFetch<{ staff: StaffMember[] }>('/api/ims/staff'),
        imsFetch<{ items: ListItem[] }>('/api/ims/lists/locations'),
      ]);
      setStaff(staffRes.staff);
      setLocations(locationRes.items);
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

  const createInvite = async (member: StaffMember) => {
    setInviting(member.id);
    try {
      const { url } = await imsFetch<{ url: string }>('/api/account/invitations', 'POST', {
        role: 'viewer',
        staffId: member.id,
        label: member.full_name.slice(0, 80),
      });
      setInvite({ name: member.full_name, url });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setInviting(null);
    }
  };

  const describe = (m: StaffMember) => {
    if (m.is_owner) return t('owner');
    if (m.is_admin) return t('admin');
    return t('permissionCount', { count: m.permissions.length });
  };

  return (
    <div className="mx-auto max-w-4xl">
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        action={
          <Button onClick={() => setEditing({ member: null })}>
            <Plus className="size-4" />
            {t('add')}
          </Button>
        }
      />

      {staff === null ? (
        failed ? (
          <Button variant="outline" onClick={() => void load()}>
            {tc('retry')}
          </Button>
        ) : (
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={tc('loading')} />
        )
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {staff.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-sm font-medium text-foreground">{m.full_name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[m.phone ? `+${m.phone}` : t('noPhone'), m.email ?? (m.has_login ? null : t('whatsappOnly')), describe(m)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {!m.is_active ? <Badge variant="outline">{tc('inactive')}</Badge> : null}
              {!m.has_login && m.is_active ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={inviting !== null}
                  onClick={() => void createInvite(m)}
                >
                  <KeyRound className="size-4" />
                  {t('giveLogin')}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                aria-label={tc('editNamed', { name: m.full_name })}
                onClick={() => setEditing({ member: m })}
              >
                <Pencil className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <StaffDialog
          member={editing.member}
          others={(staff ?? []).filter((s) => s.id !== editing.member?.id && !s.is_admin)}
          locations={locations.filter((l) => l.is_active || editing.member?.location_ids.includes(l.id))}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}

      <Dialog open={invite !== null} onOpenChange={(open) => !open && setInvite(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('inviteTitle', { name: invite?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('inviteDescription')}</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input readOnly value={invite?.url ?? ''} aria-label={t('inviteLink')} onFocus={(e) => e.target.select()} />
            <Button
              variant="outline"
              onClick={() =>
                void navigator.clipboard
                  .writeText(invite?.url ?? '')
                  .then(() => toast.success(t('copied')))
                  .catch(() => toast.error(t('copyFailed')))
              }
            >
              <Copy className="size-4" />
              {t('copy')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
