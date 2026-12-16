import type { StockRow } from './entry-types';

export interface StockGroup {
  id: string;
  name: string;
  total: number;
  grades: { id: string; name: string; total: number; lots: StockRow[] }[];
}

const sum = (rows: StockRow[]) => Math.round(rows.reduce((n, r) => n + r.weight_kg, 0) * 1000) / 1000;

function groupBy(rows: StockRow[], key: 'location' | 'grade') {
  const groups = new Map<string, StockRow[]>();
  for (const row of rows) groups.set(row[`${key}_id`], [...(groups.get(row[`${key}_id`]) ?? []), row]);
  return [...groups]
    .map(([id, items]) => ({ id, name: items[0][key], total: sum(items), items }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Location, then grade, then lots in the order they were given (oldest first). */
export function groupStock(rows: StockRow[]): StockGroup[] {
  return groupBy(rows, 'location').map(({ items, ...location }) => ({
    ...location,
    grades: groupBy(items, 'grade').map(({ items: lots, ...grade }) => ({ ...grade, lots })),
  }));
}
