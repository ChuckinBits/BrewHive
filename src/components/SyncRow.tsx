// How sync is doing, and its row in More, which opens Sync and backup (screens/Sync.tsx).

import { useEffect, useState } from 'react';
import { useQuery } from '../db/store.ts';
import { changeSyncState, readSyncState, type SyncState } from '../db/syncDevice.ts';
import { Icon } from '../icons/Icon.tsx';
import { fmtDateShort, fmtDateTime, plural, toLocalMinute } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { deviceApi, ownServer, useSyncActivity, whyText, type SyncActivity } from '../lib/sync.ts';
import { SOON_DAYS, daysLeft, keptUntil } from '../lib/syncTime.ts';
import { deviceKind, serverName } from './SyncSheets.tsx';

export const useSyncState = (): SyncState | null | undefined => useQuery(async () => (await readSyncState()) ?? null);

export const SyncTag = () => (ownServer ? null : <span className="sync-tag">Being tested</span>);

export function SyncRow() {
  const state = useSyncState();
  useTimeLeft(state);
  if (state === undefined) return null;
  return (
    <Link to="/sync" className="card more-link">
      <span className="timeline-icon">
        <Icon name="sync" size={20} />
      </span>
      <span className="more-link-text">
        <span>
          <strong>Sync and backup</strong> <SyncTag />
        </span>
        <span className="muted">
          <Summary state={state} />
        </span>
      </span>
      <Icon name="chevron" size={18} />
    </Link>
  );
}

export function sinceText(iso: string): string {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  if (minutes < 24 * 60) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
  return fmtDateTime(toLocalMinute(iso));
}

/** Asks how long the account's time is, as another device may have added a code. Nothing to ask on your own server. */
function useTimeLeft(state: SyncState | null | undefined): void {
  const token = state && !state.removed && !ownServer ? state.token : null;
  useEffect(() => {
    if (!token) return;
    // Offline it's as it last was.
    void deviceApi({ token })
      .devices()
      .then(({ until }) => changeSyncState(token, () => ({ until })))
      .catch(() => {});
  }, [token]);
}
export const isOver = ({ until }: SyncState) => !ownServer && !!until && daysLeft(until) < 0;

/** Fewer than this are over too soon for a bar. */
export const MANY_PHOTOS = 4;

/** How sync is doing after the first one: a tone for the dot, a title, and more about it. */
export function statusOf(state: SyncState, { working, waiting, problem, photos }: SyncActivity): [tone: 'ok' | 'wait', title: string, detail: string] {
  const last = state.syncedAt ? `Last synced ${sinceText(state.syncedAt)}.` : '';
  const kept = waiting ? `${plural(waiting, 'change')} ${waiting === 1 ? 'is' : 'are'} saved on this ${deviceKind()} and will sync ` : '';
  return problem === 'offline'
      ? ['wait', navigator.onLine === false ? 'Waiting for the internet' : `Waiting for ${serverName}`, `${kept ? `${kept}when ${navigator.onLine === false ? 'you’re back online' : 'it can be reached'}. ` : ''}${last}`]
      : problem === 'paused'
        ? ['wait', 'Sync is paused', `There was unusual activity on this account. Your brew log is safe on this ${deviceKind()} and works as before. Changes stay here, and sync when the pause ends. Please contact us.`]
      : isOver(state)
        ? ['wait', 'Your time has run out', `Changes stay on this ${deviceKind()} for now. Everything here is still yours. The copy in ${serverName} is kept until at least ${fmtDateShort(keptUntil(state.until!))}. A new code starts right away and picks up where you left off.`]
      : problem
        ? ['wait', 'Not syncing', `${whyText(problem)} ${last}`]
        : photos
          ? ['wait', 'Syncing photos…', photos.total >= MANY_PHOTOS ? 'You can use BrewHive meanwhile. Photos carry on whenever it’s open.' : '']
        : working && waiting
          ? ['wait', 'Syncing…', '']
          : waiting
            ? ['wait', plural(waiting, 'change') + ' to sync', '']
            : ['ok', 'Up to date', ''];
}

/** What the row in More says: how sync is doing, and whether something needs a look. */
function Summary({ state }: { state: SyncState | null }) {
  const activity = useSyncActivity();
  useEveryHalfMinute();
  if (!state) return 'Off. The same brew log on your phone and computer, with a copy only you can read.';
  const [tone, title] = statusOf(state, activity);
  const { problem, photosHeld, working, done } = activity;
  const look = state.removed
    ? 'This device isn’t linked any more'
    : (problem && problem !== 'offline') || isOver(state)
      ? title
      : state.clashes.length
        ? `${plural(state.clashes.length, 'thing')} changed on two devices`
        : !state.syncedAt
          ? !working && done !== null ? 'The first sync isn’t finished' : ''
          : photosHeld
            ? `${plural(photosHeld, 'photo')} not synced`
            : '';
  const days = state.until && !ownServer ? daysLeft(state.until) : Infinity;
  const left = days > SOON_DAYS ? null : days ? `${plural(days, 'day')} left` : 'last day';
  const text = look ? `${look}. Open to see more.` : !state.syncedAt ? 'Syncing for the first time…' : tone === 'ok' ? `${title} · ${left ?? `synced ${sinceText(state.syncedAt)}`}` : title;
  return (
    <>
      <span className={`sync-dot sync-dot-${!look && state.syncedAt ? tone : 'wait'}`} aria-hidden="true" /> {text}
    </>
  );
}

/** "Just now" gets old while the page is open. */
export function useEveryHalfMinute(): void {
  const [, again] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => again((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
}
