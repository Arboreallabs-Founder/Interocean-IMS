'use client';

import { useEffect, useState } from 'react';

import { useImsAccess } from '@/hooks/use-ims-access';
import { imsFetch } from '@/lib/ims/client';

const CHANGED = 'ims:entry-changed';
const REFRESH_MS = 60_000;

/** Call after changing an entry, so the number in the menu follows at once. */
export function announceEntryChange() {
  window.dispatchEvent(new Event(CHANGED));
}

/** How many entries wait for this person's approval. */
export function useWaitingCount(): number {
  const { can } = useImsAccess();
  const canApprove = can('purchases.approve') || can('stock.adjust');
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!canApprove) return;
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      imsFetch<{ items: unknown[] }>('/api/ims/approvals')
        .then(({ items }) => {
          if (!cancelled) setCount(items.length);
        })
        .catch(() => {
          // The next refresh will try again; the list itself shows errors.
        });
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener(CHANGED, refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener(CHANGED, refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [canApprove]);

  return canApprove ? count : 0;
}
