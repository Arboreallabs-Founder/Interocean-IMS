import { describe, expect, it } from 'vitest';

import messages from '../../../messages/en.json';
import {
  normalizePhone,
  parseFieldUpdate,
  parseListItem,
  parseNewField,
  parseSettings,
  parseStaff,
} from './validate';

const staff = {
  full_name: ' Ravi ',
  phone: '98123 45678',
  is_active: true,
  is_admin: false,
  all_locations: true,
  location_ids: [],
  permissions: ['orders.log', 'orders.log'],
};

describe('normalizePhone', () => {
  it.each([
    ['9812345678', '919812345678'],
    ['09812345678', '919812345678'],
    ['+91 98123-45678', '919812345678'],
    ['919812345678', '919812345678'],
    ['0091 9812345678', '919812345678'],
    ['+971 50 123 4567', '971501234567'],
    ['+65 8123 4567', '6581234567'],
  ])('%s becomes %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(['', '12345', 'call me', '98123456789012345'])('refuses %j', (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe('parseStaff', () => {
  it('cleans up valid input', () => {
    expect(parseStaff(staff)).toEqual({
      ok: true,
      value: { ...staff, full_name: 'Ravi', phone: '919812345678', permissions: ['orders.log'] },
    });
  });

  it.each([
    [{ full_name: ' ' }, 'nameRequired'],
    [{ phone: 'abc' }, 'phoneInvalid'],
    [{ permissions: ['admin.all'] }, 'invalidRequest'],
    [{ location_ids: ['not-an-id'] }, 'invalidRequest'],
    [{ is_admin: 'yes' }, 'invalidRequest'],
  ])('refuses %j', (patch, error) => {
    expect(parseStaff({ ...staff, ...patch })).toEqual({ ok: false, error });
  });
});

describe('parseListItem', () => {
  it('needs a type for a new location but not when renaming it', () => {
    expect(parseListItem('locations', { name: 'A' }, false)).toEqual({ ok: false, error: 'locationKindInvalid' });
    expect(parseListItem('locations', { name: 'A' }, true)).toEqual({ ok: true, value: { name: 'A' } });
  });

  it('tidies a GSTIN and refuses a wrong one', () => {
    expect(parseListItem('clients', { gstin: '27aapfu 0939f1zv' }, true)).toEqual({
      ok: true,
      value: { gstin: '27AAPFU0939F1ZV' },
    });
    expect(parseListItem('clients', { gstin: '123' }, true)).toEqual({ ok: false, error: 'gstinInvalid' });
  });

  it('ignores properties that are not editable', () => {
    expect(parseListItem('grades', { name: 'A', account_id: 'x', id: 'y' }, true)).toEqual({
      ok: true,
      value: { name: 'A' },
    });
  });
});

describe('fields', () => {
  const field = { process: 'purchase', label: 'LR no', field_type: 'text', requirement: 'required' };

  it('puts every custom amount behind a price permission', () => {
    const kind = (process: string) => {
      const result = parseNewField({ ...field, process, field_type: 'money' });
      return result.ok ? result.value.price_kind : null;
    };
    expect(kind('purchase')).toBe('purchase');
    expect(kind('order')).toBe('sale');
    expect(kind('delivery')).toBe('sale');
  });

  it('needs choices for a choice and refuses built-in types', () => {
    expect(parseNewField({ ...field, field_type: 'choice', choices: [' ', ''] }).ok).toBe(false);
    expect(parseNewField({ ...field, field_type: 'reference' }).ok).toBe(false);
  });

  it('never lets an update touch the type or the lock', () => {
    expect(parseFieldUpdate({ label: 'X', is_locked: false, field_type: 'photo' })).toEqual({
      ok: true,
      value: { label: 'X' },
    });
  });
});

describe('parseSettings', () => {
  it('accepts valid limits and approvals', () => {
    expect(parseSettings({ weight_tolerance_pct: 1.256, approvals: { order: 2 } })).toEqual({
      ok: true,
      value: { limits: { weight_tolerance_pct: 1.26 }, approvals: { order: 2 } },
    });
  });

  it.each([
    [{ weight_tolerance_pct: -1 }, 'toleranceInvalid'],
    [{ weight_tolerance_pct: null }, 'toleranceInvalid'],
    [{ approval_reminder_hours: 1.5 }, 'reminderInvalid'],
    [{ draft_days: 0 }, 'draftDaysInvalid'],
    [{ approvals: { order: 11 } }, 'approvalsInvalid'],
    [{ approvals: { payroll: 1 } }, 'approvalsInvalid'],
  ])('refuses %j', (body, error) => {
    expect(parseSettings(body)).toEqual({ ok: false, error });
    expect(messages.Api.ims).toHaveProperty(error);
  });
});
