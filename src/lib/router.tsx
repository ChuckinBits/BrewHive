// A tiny router. Addresses look like index.html#/batches/123, which works on
// any static host (GitHub Pages included) with no server rules.
//
// The current path is kept in memory and mirrored to the address bar, so
// navigation keeps working even where the browser will not let a page change
// its own address (some embedded previews).

import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';

function readHash(): string {
  const hash = window.location.hash.replace(/^#/, '');
  // A short link's secret on its own: brewhive.app/r/#… opened offline, sent on here by the site's
  // service worker, which can't change what follows the #.
  if (/^[A-Za-z0-9_-]{22}$/.test(hash)) return `/s/${hash}`;
  return hash.startsWith('/') ? hash : '/';
}

let current = readHash();
const listeners = new Set<() => void>();

// How far into the app's own history this page is, so Back can go to the page you came from: 0 on
// the first page opened (or one opened from a link outside the app). Kept in each history entry, so
// it survives a reload. Where the address can't be changed, the trail keeps the pages instead.
let depth = 0;
let historyWorks = true;
const trail: string[] = [current];
try {
  const saved = (window.history.state as { depth?: unknown } | null)?.depth;
  if (typeof saved === 'number') depth = saved;
  else window.history.replaceState({ depth: 0 }, '', window.location.href);
} catch {
  historyWorks = false;
}

function emit(): void {
  for (const listener of listeners) listener();
}

function onAddressChange(): void {
  const saved = (window.history.state as { depth?: unknown } | null)?.depth;
  depth = typeof saved === 'number' ? saved : 0;
  const next = readHash();
  if (next !== current) {
    current = next;
    emit();
  }
}

window.addEventListener('popstate', onAddressChange);
window.addEventListener('hashchange', onAddressChange);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface Route {
  /** The path without the query, such as "/batches/123". */
  path: string;
  query: URLSearchParams;
}

export function useRoute(): Route {
  const address = useSyncExternalStore(subscribe, () => current);
  const [path, search = ''] = address.split('?');
  return { path: path.replace(/\/+$/, '') || '/', query: new URLSearchParams(search) };
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (to === current) return;
  current = to;
  if (options.replace) trail[trail.length - 1] = to;
  else trail.push(to);
  try {
    if (options.replace) window.history.replaceState({ depth }, '', '#' + to);
    else {
      window.history.pushState({ depth: depth + 1 }, '', '#' + to);
      depth++;
    }
  } catch {
    // The address bar could not be updated; the in-memory path still drives the app.
    historyWorks = false;
  }
  emit();
}

/**
 * Back to the page you came from, as the browser's back would: from a bottle to the cellar entry it was
 * opened from, from a recipe to the batch. On the first page opened, `fallback` (the page's usual
 * parent) takes its place.
 */
export function goBack(fallback: string): void {
  if (historyWorks && depth > 0) window.history.back();
  else if (!historyWorks && trail.length > 1) {
    trail.pop();
    current = trail[trail.length - 1];
    emit();
  } else navigate(fallback, { replace: true });
}

/**
 * A link to `to` that remembers where it was followed from, so that page's Back returns there instead
 * of its usual parent (the shopping list opened from a batch goes back to the batch).
 */
export function withFrom(to: string, from: string): string {
  return `${to}${to.includes('?') ? '&' : '?'}from=${encodeURIComponent(from)}`;
}

/** The current address, query included, for withFrom: so the page opened goes back here, and on from here. */
export function useHere(): string {
  const { path, query } = useRoute();
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}

/** Where a page was opened from, if it was opened with withFrom: an address inside the app. */
export function useFrom(): string | null {
  const from = useRoute().query.get('from');
  return from && from.startsWith('/') && !from.startsWith('//') ? from : null;
}

/** Matches "/batches/:id" against a path. Returns the named parts, or null when it does not match. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split('/').filter(Boolean);
  const have = path.split('/').filter(Boolean);
  if (want.length !== have.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(':')) params[want[i].slice(1)] = decodeURIComponent(have[i]);
    else if (want[i] !== have[i]) return null;
  }
  return params;
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  children?: ReactNode;
}

export function Link({ to, children, ...rest }: LinkProps) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Let the browser handle new-tab clicks; handle plain clicks in the app.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a href={'#' + to} {...rest} onClick={onClick}>
      {children}
    </a>
  );
}
