// The filter chip picked on a list (Batches, Cellar), kept while the app is open: opening one from
// the list and coming back shows the same filter. Reopening the app starts on the first again.

import { useState } from 'react';

const picked = new Map<string, string>();

export function useListFilter<T extends string>(screen: string, first: T): [T, (filter: T) => void] {
  const [filter, setFilter] = useState<T>(() => (picked.get(screen) as T | undefined) ?? first);
  const pick = (next: T) => {
    picked.set(screen, next);
    setFilter(next);
  };
  return [filter, pick];
}
