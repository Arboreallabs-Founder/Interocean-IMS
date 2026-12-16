import { describe, expect, it } from 'vitest';

import { parseAction, parseAdjustment, parsePurchase, sniffFileType } from './entry-input';

const ID = '10000000-0000-4000-8000-000000000001';

describe('parsePurchase', () => {
  it('accepts plain values', () => {
    const body = { values: { grade: ID, weight: 30000, notes: null }, prices: { purchase_price: 6200 } };
    expect(parsePurchase(body)).toEqual({ ok: true, value: body });
  });

  it('refuses anything that is not a flat set of values', () => {
    for (const body of [
      {},
      { values: {}, prices: [] },
      { values: { notes: { a: 1 } }, prices: {} },
      { values: { weight: Infinity }, prices: {} },
      { values: { grade: 'G1' }, prices: {} },
    ]) {
      expect(parsePurchase(body).ok).toBe(false);
    }
  });
});

describe('parseAction', () => {
  it('needs the version the approver looked at', () => {
    expect(parseAction({ action: 'approve' }).ok).toBe(false);
    expect(parseAction({ action: 'approve', revision: 2 })).toEqual({ ok: true, value: { action: 'approve', revision: 2 } });
  });

  it('needs a reason to reject, correct or cancel', () => {
    for (const action of ['reject', 'correct', 'void']) {
      expect(parseAction({ action, revision: 1, reason: '  ' })).toEqual({ ok: false, error: 'reasonRequired' });
      expect(parseAction({ action, revision: 1, reason: 'Wrong' }).ok).toBe(true);
    }
  });

  it('refuses unknown actions', () => {
    expect(parseAction({ action: 'post' }).ok).toBe(false);
  });
});

describe('parseAdjustment', () => {
  const good = { lot_id: ID, location_id: ID, counted_kg: 0, reason: 'Monthly count' };
  it('allows a count of zero but not less', () => {
    expect(parseAdjustment(good).ok).toBe(true);
    expect(parseAdjustment({ ...good, counted_kg: -1 })).toEqual({ ok: false, error: 'fieldInvalid' });
    expect(parseAdjustment({ ...good, counted_kg: '5' }).ok).toBe(false);
  });
});

describe('sniffFileType', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  it('goes by content, not by name', () => {
    expect(sniffFileType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(sniffFileType(bytes('RIFF1234WEBPVP8 '))?.ext).toBe('webp');
    expect(sniffFileType(bytes('%PDF-1.7'))?.ext).toBe('pdf');
    expect(sniffFileType(bytes('<html><script>'))).toBeNull();
    expect(sniffFileType(new Uint8Array())).toBeNull();
  });
});
