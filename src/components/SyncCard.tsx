// The Sync and backup card in More: turning it on, how it's doing, and the linked devices.

import { useEffect, useState } from 'react';
import { getOne } from '../db/idb.ts';
import { saveSettled, useQuery } from '../db/store.ts';
import { changeSyncState, readSyncState, unlinkDevice, type SyncState } from '../db/syncDevice.ts';
import type { Base } from '../db/types.ts';
import { fmtDateShort, fmtDateTime, plural, toLocalMinute, today } from '../lib/format.ts';
import { SUPPORT, deviceApi, ownServer, stopSync, syncAgain, useSyncActivity, whyText, type SyncActivity } from '../lib/sync.ts';
import { changeRecoveryKey, linkedDevices } from '../lib/syncAccount.ts';
import { formatBytes } from '../lib/photos.ts';
import type { SyncDevice, SyncSpace } from '../lib/syncApi.ts';
import { clashName, clashText, withOther } from '../lib/syncClash.ts';
import { newRecoveryKey } from '../lib/syncKeys.ts';
import { SOON_DAYS, daysLeft, keptUntil, timeLeftText } from '../lib/syncTime.ts';
import type { Clash } from '../lib/syncMerge.ts';
import { navigate } from '../lib/router.tsx';
import { AddCodeSheet, DeviceRows, JoinSheet, KeyStep, LinkCodeSheet, Problem, RemoveSheet, SyncProgress, TurnOnSheet, deviceKind, serverName, useTry } from './SyncSheets.tsx';
import { EarlierSheet } from './SyncEarlier.tsx';
import { CollapsibleCard } from './CollapsibleCard.tsx';
import { Sheet, toast } from './ui.tsx';

export const useSyncState = (): SyncState | null | undefined => useQuery(async () => (await readSyncState()) ?? null);

type Open = 'on' | 'code' | 'join' | 'link' | 'devices' | 'key' | 'clashes' | 'earlier' | 'off' | null;

/** `scanned` is a link code from a QR code. `arrived` is whether the page was opened to get to this card. */
export function SyncCard({ scanned, arrived, onSaveFirst }: { scanned?: string; arrived?: boolean; onSaveFirst: () => void }) {
  const state = useSyncState();
  const [open, setOpen] = useState<Open>(null);
  const [code, setCode] = useState('');
  const [here, setHere] = useState(false);
  const loaded = state !== undefined;
  useEffect(() => {
    if (!arrived) setHere(false);
    if (!loaded || !arrived) return;
    if (scanned && state && !state.removed) toast('This device is linked already');
    else if (scanned) {
      setCode(scanned);
      setOpen('join');
    }
    // So that a used code isn't tried again on a reload.
    navigate('/more', { replace: true });
    setHere(true);
  }, [loaded, arrived, scanned]);
  useTimeLeft(state);
  if (!loaded) return null;
  const close = () => setOpen(null);
  return (
    <CollapsibleCard id="sync" title="Sync and backup" badge={!ownServer && <span className="sync-tag">Being tested</span>} summary={<Summary state={state} />} startsFolded goTo={here} className="sync-card">
      {!state || state.removed ? (
        <>
          <p className="muted">
            {state?.removed
              ? 'This device isn’t linked any more: it was removed, or the synced copy was deleted. Your brew log is still here, and changes stay on this device.'
              : `${ownServer ? 'Off. ' : ''}Keep the same brew log on your phone and computer, with a copy ${ownServer ? 'on your server' : 'in BrewHive Cloud'} that only you can read.${ownServer ? '' : ' For now it takes a code from us.'}`}
          </p>
          <button type="button" className={ownServer ? 'btn btn-primary btn-block' : 'btn btn-block'} onClick={() => setOpen('on')}>
            {ownServer ? 'Turn on' : 'I have a code'}
          </button>
          <button type="button" className="btn btn-block" onClick={() => setOpen('join')}>
            I already use it on another device
          </button>
          {state?.removed && (
            <button type="button" className="btn btn-quiet btn-block" onClick={() => void unlinkDevice()}>
              OK, leave it off
            </button>
          )}
        </>
      ) : (
        <Linked state={state} onOpen={setOpen} />
      )}
      {ownServer && !state && <p className="field-hint">On your own server, {ownServer}.</p>}
      {open === 'on' && <TurnOnSheet onClose={close} />}
      {open === 'join' && <JoinSheet code={code} onSaveFirst={onSaveFirst} onClose={close} />}
      {state && open === 'code' && <AddCodeSheet state={state} onClose={close} />}
      {state && open === 'link' && <LinkCodeSheet state={state} onClose={close} />}
      {state && open === 'devices' && <DevicesSheet state={state} onClose={close} />}
      {state && open === 'key' && <NewKeySheet state={state} onClose={close} />}
      {state && open === 'clashes' && <ClashSheet state={state} onClose={close} />}
      {state && open === 'earlier' && <EarlierSheet state={state} onClose={close} />}
      {state && open === 'off' && <OffSheet state={state} onClose={close} />}
    </CollapsibleCard>
  );
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Couldn’t copy it here');
  }
}

function sinceText(iso: string): string {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  if (minutes < 24 * 60) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
  return fmtDateTime(toLocalMinute(iso));
}

/** Until the first sync is over: how far it is, and why if it stopped. */
function FirstStatus({ state, activity }: { state: SyncState; activity: SyncActivity }) {
  const { working, problem, done } = activity;
  const offline = navigator.onLine === false;
  const carriesOn = 'It carries on from here by itself, and nothing is lost.';
  const stopped =
    problem === 'offline'
      ? `${offline ? 'You’re offline.' : `${serverName.replace(/^y/, 'Y')} can’t be reached right now.`} ${carriesOn}`
      : problem
        ? whyText(problem)
        : !working && done
          ? carriesOn
          : '';
  return (
    <>
      <p className="sync-status" role="status">
        <span className="sync-dot sync-dot-wait" aria-hidden="true" />
        <strong>{stopped ? 'The first sync isn’t finished' : working && done !== null ? 'Syncing for the first time…' : 'Getting ready to sync…'}</strong>
      </p>
      {done !== null && <SyncProgress done={done} total={state.firstTotal ?? 0} />}
      {stopped ? <p className="muted">{stopped}</p> : done !== null && <p className="muted">You can use BrewHive meanwhile. Keep it open until this is done.</p>}
    </>
  );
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
const isOver = ({ until }: SyncState) => !ownServer && !!until && daysLeft(until) < 0;

/** Fewer than this are over too soon for a bar. */
const MANY_PHOTOS = 4;

/** What the server keeps for this account. Asked for when the card opens, and again after photos or when it's paused. */
function useSpace(state: SyncState, photos: boolean, paused: boolean): SyncSpace | null {
  const [space, setSpace] = useState<SyncSpace | null>(null);
  const first = !state.syncedAt && !paused;
  useEffect(() => {
    let live = true;
    // An older server doesn't say, and offline it can't.
    if (!first && !photos) deviceApi(state).space().then((s) => live && setSpace(s), () => {});
    return () => {
      live = false;
    };
  }, [state.token, first, photos, paused]);
  return space;
}

function SpaceUsed({ space }: { space: SyncSpace }) {
  const { bytes, photoBytes, photoMost } = space;
  return (
    <li>
      <span>
        Space used
        <small>
          {formatBytes(bytes + photoBytes)}, {plural(space.photos, 'photo')}
          {photoMost && photoBytes > photoMost * 0.8 ? `. Photos can take up to ${formatBytes(photoMost)}` : ''}
        </small>
      </span>
    </li>
  );
}

/** How sync is doing after the first one: a tone for the dot, a title, and more about it. */
function statusOf(state: SyncState, { working, waiting, problem, photos }: SyncActivity): [tone: 'ok' | 'wait', title: string, detail: string] {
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

/** What the folded card says: how sync is doing, and whether something needs a look. */
function Summary({ state }: { state: SyncState | null }) {
  const activity = useSyncActivity();
  useEveryHalfMinute();
  if (!state) return 'Off';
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
function useEveryHalfMinute(): void {
  const [, again] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => again((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
}

function Status({ state, activity }: { state: SyncState; activity: SyncActivity }) {
  const { problem, tooBig, photos, photosHeld, photosWhy, photosLater } = activity;
  const [tone, title, detail] = statusOf(state, activity);
  return (
    <>
      <p className="sync-status" role="status">
        <span className={`sync-dot sync-dot-${tone}`} aria-hidden="true" />
        <strong>{title}</strong>
        {tone === 'ok' && state.syncedAt && <span className="muted"> · synced {sinceText(state.syncedAt)}</span>}
      </p>
      {!problem && photos && photos.total >= MANY_PHOTOS && <SyncProgress done={photos.done} total={photos.total} photos />}
      {detail && <p className="muted">{detail}</p>}
      {tooBig > 0 && <p className="muted">{plural(tooBig, 'thing')} {tooBig === 1 ? 'is' : 'are'} too big to sync and {tooBig === 1 ? 'stays' : 'stay'} on this {deviceKind()}.</p>}
      {photosLater && !problem && <p className="muted">A lot of photos were downloaded today. The rest come tomorrow.</p>}
      {photosHeld > 0 && (
        <p className="muted">
          {photosWhy === 'space' ? 'Your space for photos is full. ' : photosWhy === 'off' ? `${serverName.replace(/^y/, 'Y')} doesn’t keep photos yet. ` : ''}
          {plural(photosHeld, 'photo')} {photosHeld === 1 ? 'isn’t' : 'aren’t'} synced and {photosHeld === 1 ? 'stays' : 'stay'} on this {deviceKind()}.
        </p>
      )}
    </>
  );
}

function Linked({ state, onOpen }: { state: SyncState; onOpen: (open: Open) => void }) {
  const activity = useSyncActivity();
  useEveryHalfMinute();
  const clashes = state.clashes.length;
  const paused = activity.problem === 'paused';
  const over = isOver(state) && !paused;
  const space = useSpace(state, !!activity.photos, paused);
  const number = ownServer ? undefined : space?.account;
  return (
    <>
      {state.syncedAt || paused ? <Status state={state} activity={activity} /> : <FirstStatus state={state} activity={activity} />}
      {over && (
        <button type="button" className="btn btn-primary btn-block" onClick={() => onOpen('code')}>
          Add a code
        </button>
      )}
      {ownServer && (
        <p className="muted">
          On your own server, <strong>{ownServer}</strong>
        </p>
      )}
      {clashes > 0 && (
        <button type="button" className="btn btn-block" onClick={() => onOpen('clashes')}>
          {plural(clashes, 'thing')} changed on two devices
        </button>
      )}
      <ul className="cloud-list">
        {!ownServer && !over && state.until !== undefined && (
          <li>
            <span>
              Time left
              <small>{timeLeftText(state.until)}</small>
            </span>
            {state.until && !paused && (
              <button type="button" className="btn btn-small" onClick={() => onOpen('code')}>
                Add a code
              </button>
            )}
          </li>
        )}
        <li>
          <span>
            Devices
            <small>This one is “{state.name}”</small>
          </span>
          <button type="button" className="btn btn-small" onClick={() => onOpen('devices')}>
            See all
          </button>
          {!paused && (
            <button type="button" className="btn btn-small" onClick={() => onOpen('link')}>
              Link a device
            </button>
          )}
        </li>
        {state.syncedAt && !paused && (
          <li>
            <span>
              Earlier days
              <small>Go back up to 30 days</small>
            </span>
            <button type="button" className="btn btn-small" aria-label="Look at earlier days" onClick={() => onOpen('earlier')}>
              Look
            </button>
          </li>
        )}
        <li>
          <span>
            Recovery key
            <small>{state.keySavedOn ? `Saved ${fmtDateShort(state.keySavedOn)}` : 'The way back if you lose every device'}</small>
          </span>
          <button type="button" className="btn btn-small" onClick={() => onOpen('key')}>
            Make a new one
          </button>
        </li>
        {space && !paused && <SpaceUsed space={space} />}
        {number && (
          <li>
            <span>
              Account number
              <small>{number}. For when you write to us</small>
            </span>
            <button type="button" className="btn btn-small" aria-label="Copy the account number" onClick={() => void copy(number)}>
              Copy
            </button>
          </li>
        )}
      </ul>
      {paused && !ownServer && (
        <a className="btn btn-primary btn-block" href={`mailto:${SUPPORT}?subject=${encodeURIComponent(`Paused account${number ? ` ${number}` : ''}`)}`}>
          Write to us
        </a>
      )}
      <div className="button-row">
        <button type="button" className="btn btn-small" disabled={activity.working} onClick={() => void syncAgain()}>
          {paused ? 'Check again' : 'Sync now'}
        </button>
        <button type="button" className="btn btn-small btn-quiet" onClick={() => onOpen('off')}>
          Turn off
        </button>
      </div>
    </>
  );
}

function DevicesSheet({ state, onClose }: { state: SyncState; onClose: () => void }) {
  const [about, setAbout] = useState<{ devices: SyncDevice[] } | null>(null);
  const [removing, setRemoving] = useState<SyncDevice | null>(null);
  const { problem, run } = useTry();
  const load = () => run(async () => setAbout(await linkedDevices(deviceApi(state), state)));
  useEffect(() => {
    void load();
  }, []);
  return (
    <Sheet title="Linked devices" onClose={onClose}>
      <div className="cloud-sheet">
        {!about && !problem && <p>Looking…</p>}
        <Problem text={problem?.text} />
        {about && <DeviceRows devices={about.devices} onRemove={setRemoving} />}
      </div>
      {removing && <RemoveSheet account={state} device={removing} onRemoved={() => void load()} onClose={() => setRemoving(null)} />}
    </Sheet>
  );
}

function NewKeySheet({ state, onClose }: { state: SyncState; onClose: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const { busy, problem, run } = useTry();
  const save = () =>
    run(async () => {
      await changeRecoveryKey(deviceApi(state), state, key!);
      await changeSyncState(state.token, () => ({ keySavedOn: today() }));
      toast('Your new recovery key works from now on');
      onClose();
    });
  if (key)
    return (
      <Sheet title="Save your new key" onClose={() => !busy && onClose()}>
        <KeyStep recoveryKey={key} label="I saved it, use this one" busy={busy} problem={problem?.text} onSaved={() => void save()} />
      </Sheet>
    );
  return (
    <Sheet title="Make a new recovery key?" onClose={onClose}>
      <div className="cloud-sheet">
        <p>For when you’ve lost your key, or someone else may have seen it. The old one stops working. Your devices stay linked.</p>
        <Problem text={problem?.text} />
        <button type="button" className="btn btn-primary btn-block" onClick={() => void run(async () => setKey(await newRecoveryKey()))}>
          Make a new one
        </button>
        <button type="button" className="btn btn-block" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}

const sameClash = (a: Clash, b: Clash) => JSON.stringify(a) === JSON.stringify(b);

function ClashSheet({ state, onClose }: { state: SyncState; onClose: () => void }) {
  const [clash] = state.clashes;
  const record = useQuery(async () => (clash ? ((await getOne<Record<string, unknown> & Base>(clash.store, clash.id)) ?? null) : null), [clash]);
  if (!clash || record === undefined) return null;
  const settle = async (other: boolean) => {
    if (other) {
      const next = record && !record.deletedAt ? withOther(clash, record) : null;
      if (next) await saveSettled(clash.store, next);
      else toast('It was changed again since, so it stays as it is.');
    }
    if (state.clashes.length === 1) onClose();
    await changeSyncState(state.token, (now) => ({ clashes: now.clashes.filter((c) => !sameClash(c, clash)) }));
  };
  const { label, used, other } = clashText(clash);
  const here = `This ${deviceKind()}`;
  const when = (at?: string) => (at ? `, ${fmtDateTime(toLocalMinute(at))}` : '');
  return (
    <Sheet title="Changed on two devices" onClose={onClose}>
      <div className="cloud-sheet">
        <p>
          <strong>{clashName(clash, record ?? undefined)}</strong> was edited on two devices before they could sync. Changes to different things were both kept. This was changed on both:
        </p>
        <h3 className="cloud-head">{label}</h3>
        <ul className="cloud-list sync-sides">
          <li>
            <span>
              {used}
              <small>
                {clash.mine ? here : 'Another device'}
                {when(clash.usedAt)}. Used now
              </small>
            </span>
          </li>
          <li>
            <span>
              {other}
              <small>
                {clash.mine ? 'Another device' : here}
                {when(clash.otherAt)}
              </small>
            </span>
            <button type="button" className="btn btn-small" onClick={() => void settle(true)}>
              Use this
            </button>
          </li>
        </ul>
        <button type="button" className="btn btn-primary btn-block" onClick={() => void settle(false)}>
          Keep it as it is
        </button>
        {state.clashes.length > 1 && <p className="field-hint sync-center">{state.clashes.length - 1} more after this</p>}
      </div>
    </Sheet>
  );
}

function OffSheet({ onClose }: { state: SyncState; onClose: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const { busy, problem, run } = useTry();
  const stop = (everywhere: boolean) =>
    run(async () => {
      await stopSync(everywhere);
      toast(everywhere ? 'The synced copy is deleted' : 'Sync is off on this device');
      onClose();
    });
  if (deleting)
    return (
      <Sheet title="Delete the synced copy?" onClose={onClose}>
        <div className="cloud-sheet">
          <p>
            The copy {ownServer ? 'on your server' : 'in BrewHive Cloud'} is deleted for good, and all your devices stop syncing. Each one keeps the brew log it has.{!ownServer && <strong> Your code can’t be used again.</strong>}
          </p>
          <Problem text={problem?.text} />
          <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={() => void stop(true)}>
            Delete the synced copy
          </button>
          <button type="button" className="btn btn-block" onClick={onClose}>
            Cancel
          </button>
        </div>
      </Sheet>
    );
  return (
    <Sheet title="Turn off sync?" onClose={onClose}>
      <div className="cloud-sheet">
        <p>This {deviceKind()} stops syncing and keeps its brew log. Your other devices and the synced copy stay as they are, and you can link it again with a code or your recovery key.</p>
        <Problem text={problem?.text} />
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void stop(false)}>
          Turn off on this {deviceKind()}
        </button>
        <button type="button" className="btn btn-block btn-danger-quiet" disabled={busy} onClick={() => setDeleting(true)}>
          Delete the synced copy
        </button>
        <button type="button" className="btn btn-block" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
