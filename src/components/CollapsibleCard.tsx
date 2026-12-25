// A card that folds to its title: tap the title to hide it, and again to show it. Folded, it shows a
// short summary. Each card remembers whether it was folded (a batch page's cards, on every batch).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons/Icon.tsx';

const key = (id: string) => `brewhive.card-folded.${id}`;
function remembered(id: string, startsFolded: boolean): boolean {
  try {
    const saved = localStorage.getItem(key(id));
    return saved === null ? startsFolded : saved === '1';
  } catch {
    return startsFolded;
  }
}

export function CollapsibleCard({
  id,
  title,
  summary,
  badge,
  actions,
  startsFolded = false,
  goTo = false,
  className = '',
  children,
}: {
  /** Which card it is, the same on every batch: its folding is remembered by this. */
  id: string;
  title: string;
  /** Shown when folded, such as "8 ingredients · 2 to add". */
  summary?: ReactNode;
  /** Shown beside the title, folded or not, such as "Dose due". */
  badge?: ReactNode;
  /** Buttons beside the title, shown when open. */
  actions?: ReactNode;
  /** Folded until it's first opened. */
  startsFolded?: boolean;
  /** The page was opened to get to this card: it's open for now, and scrolled to. */
  goTo?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [folded, setFolded] = useState(() => remembered(id, startsFolded));
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!goTo) return;
    setFolded(false);
    // After the page has gone to its top.
    setTimeout(() => card.current?.scrollIntoView({ block: 'center' }), 50);
  }, [goTo]);
  const toggle = () => {
    const next = !folded;
    setFolded(next);
    try {
      if (next === startsFolded) localStorage.removeItem(key(id));
      else localStorage.setItem(key(id), next ? '1' : '0');
    } catch {
      // Not remembered, but still folded.
    }
  };
  return (
    <section className={`card fold-card${folded ? ' fold-card-folded' : ''} ${className}`.trim()} aria-labelledby={`card-${id}`} ref={card}>
      <div className="card-head">
        <h2 id={`card-${id}`} className="fold-title">
          <button type="button" className="fold-toggle" aria-expanded={!folded} onClick={toggle}>
            <span className={`fold-chevron${folded ? '' : ' open'}`} aria-hidden="true">
              <Icon name="chevron" size={16} />
            </span>
            {title}
          </button>
        </h2>
        {badge}
        {!folded && actions}
      </div>
      {folded ? summary && <p className="fold-summary">{summary}</p> : children}
    </section>
  );
}
