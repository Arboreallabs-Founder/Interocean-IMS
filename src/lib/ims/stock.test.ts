import { expect, it } from 'vitest';

import type { StockRow } from './entry-types';
import { groupStock } from './stock';

const row = (location: string, grade: string, lot: string, weight_kg: number): StockRow => ({
  location_id: `l-${location}`, location, grade_id: `g-${grade}`, grade, lot_id: lot, lot_ref: lot,
  boat_name: null, received_at: '2026-12-16T00:00:00Z', weight_kg,
});

it('totals stock by location and grade without rounding dust', () => {
  const groups = groupStock([
    row('Yard', 'G1', 'P-1', 0.1),
    row('Port', 'G2', 'P-2', 5),
    row('Yard', 'G1', 'P-3', 0.2),
    row('Port', 'G1', 'P-4', 7),
  ]);
  expect(groups.map((g) => [g.name, g.total])).toEqual([['Port', 12], ['Yard', 0.3]]);
  expect(groups[0].grades.map((g) => g.name)).toEqual(['G1', 'G2']);
  expect(groups[1].grades[0].lots.map((l) => l.lot_ref)).toEqual(['P-1', 'P-3']);
});
