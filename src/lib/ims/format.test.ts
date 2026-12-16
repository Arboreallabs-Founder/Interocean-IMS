import { describe, expect, it } from 'vitest';

import { formatChange, formatMoney, formatWeight, parseAmount, parseWeight, toLocalInput } from './format';

describe('weights', () => {
  it('shows kg and tonnes with Indian grouping', () => {
    expect(formatWeight(30000)).toBe('30,000 kg (30 t)');
    expect(formatWeight(1234567.5)).toBe('12,34,567.5 kg (1,234.568 t)');
  });

  it('always shows the direction of a change', () => {
    expect(formatChange(400)).toBe('+400 kg (0.4 t)');
    expect(formatChange(-400)).toBe('−400 kg (0.4 t)');
  });

  it('reads what people type', () => {
    expect(parseWeight('30,000', 'kg')).toBe(30000);
    expect(parseWeight(' 29.8 ', 't')).toBe(29800);
    expect(parseWeight('0.0001', 't')).toBe(0.1);
    expect(parseWeight('', 'kg')).toBeNull();
    for (const bad of ['30t', '-5', '1.2.3', '1e5', '.']) expect(parseWeight(bad, 'kg')).toBeUndefined();
  });
});

describe('money', () => {
  it('formats rupees and keeps paise only when there are any', () => {
    expect(formatMoney(620000)).toBe('₹6,20,000');
    expect(parseAmount('6,200.50')).toBe(6200.5);
  });
});

describe('toLocalInput', () => {
  it('round-trips through the viewer’s time zone', () => {
    const at = new Date('2026-12-16T05:30:00Z');
    expect(new Date(toLocalInput(at)).getTime()).toBe(at.getTime());
  });
});
