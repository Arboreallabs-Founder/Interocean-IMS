import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import messages from '../../../messages/en.json';
import { can, PERMISSION_GROUPS, permissionMessageKey, PERMISSIONS, type ImsAccess } from './permissions';

describe('permissions', () => {
  it('matches the list the database accepts', () => {
    const sql = readFileSync('supabase/migrations/071_ims_foundation.sql', 'utf8');
    const list = sql.match(/ims_permission_keys\(\)[\s\S]*?ARRAY\[([\s\S]*?)\]/)?.[1] ?? '';
    expect([...list.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...PERMISSIONS]);
  });

  it('has a label for every group and switch', () => {
    expect(Object.keys(messages.Ims.permissionGroup)).toEqual(PERMISSION_GROUPS.map((g) => g.id));
    expect(Object.keys(messages.Ims.permission).sort()).toEqual(PERMISSIONS.map(permissionMessageKey).sort());
  });

  it('denies when access is missing or the switch is off', () => {
    const access = { permissions: ['orders.view'] } as unknown as ImsAccess;
    expect(can(access, 'orders.view')).toBe(true);
    expect(can(access, 'orders.approve')).toBe(false);
    expect(can(null, 'orders.view')).toBe(false);
  });
});
