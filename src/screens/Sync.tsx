// Sync and backup, opened from More: turning it on, how it's doing, the linked devices, getting things back and the account.

import { useEffect, useState, type ReactNode } from 'react';
import { getOne } from '../db/idb.ts';
import { saveSettled, useQuery } from '../db/store.ts';
import { changeSyncState, unlinkDevice, type SyncState } from '../db/syncDevice.ts';
import type { Base } from '../db/types.ts';
import { fmtDateShort, fmtDateTime, plural, toLocalMinute, today } from '../lib/format.ts';
import { SUPPORT, deviceApi, ownServer, stopSync, syncAgain, useSyncActivity, whyText, type SyncActivity } from '../lib/sync.ts';
import { changeRecoveryKey, linkedDevices } from '../lib/syncAccount.ts';
import { formatBytes } from '../lib/photos.ts';
import type { SyncDevice, SyncSpace } from '../lib/syncApi.ts';
import { clashName, clashText, withOther } from '../lib/syncClash.ts';
import { newRecoveryKey } from '../lib/syncKeys.ts';
import { timeLeftText } from '../lib/syncTime.ts';
import type { Clash } from '../lib/syncMerge.ts';
import { Link, navigate } from '../lib/router.tsx';
import { AddCodeSheet, DeviceRows, JoinSheet, KeyStep, LinkCodeSheet, Problem, RemoveSheet, SyncProgress, TurnOnSheet, deviceKind, serverName, useTry } from '../components/SyncSheets.tsx';
import { EarlierSheet } from '../components/SyncEarlier.tsx';
import { MANY_PHOTOS, SyncTag, isOver, sinceText, statusOf, useEveryHalfMinute, useSyncState } from '../components/SyncRow.tsx';
import { saveBackup } from '../components/saveBackup.ts';
import { Sheet, TopBar, toast } from '../components/ui.tsx';

type Open = 'on' | 'code' | 'join' | 'link' | 'key' | 'clashes' | 'earlier' | 'off' | null;

/** `scanned` is a link code from a QR code. */
export function SyncScreen({ scanned }: { scanned?: string }) {
  const state = useSyncState();
  const [open, setOpen] = useState<Open>(null);
  const [code, setCode] = useState('');
  const loaded = state !== undefined;
  useEffect(() => {
    if (!loaded || !scanned) return;
    if (state && !state.removed) toast('This device is linked already');
    else {
      setCode(scanned);
      setOpen('join');
    }
    // So that a used code isn't tried again on a reload.
    navigate('/sync', { replace: true });
  }, [loaded, scanned]);
  const close = () => setOpen(null);
  return (
    <>
      <TopBar title="Sync and backup" back="/more">
        <SyncTag />
      </TopBar>
      {loaded && (
        <section className="sync-page" aria-label="Sync and backup">
          {!state || state.removed ? <NotLinked state={state} onOpen={setOpen} /> : <Linked state={state} sheet={open} onOpen={setOpen} />}
        </section>
      )}
      {open === 'on' && <TurnOnSheet onClose={close} />}
      {open === 'join' && <JoinSheet code={code} onSaveFirst={() => void saveBackup(true)} onClose={close} />}
      {state && open === 'code' && <AddCodeSheet state={state} onClose={close} />}
      {state && open === 'link' && <LinkCodeSheet state={state} onClose={close} />}
      {state && open === 'key' && <NewKeySheet state={state} onClose={close} />}
      {state && open === 'clashes' && <ClashSheet state={state} onClose={close} />}
      {state && open === 'earlier' && <EarlierSheet state={state} onClose={close} />}
      {state && open === 'off' && <OffSheet state={state} onClose={close} />}
    </>
  );
}

function NotLinked({ state, onOpen }: { state: SyncState | null; onOpen: (open: Open) => void }) {
  return (
    <section className="card sync-card">
      <p className="muted">
        {state?.removed
          ? 'This device isn’t linked any more: it was removed, or the synced copy was deleted. Your brew log is still here, and changes stay on this device.'
          : `${ownServer ? 'Off. ' : ''}Keep the same brew log on your phone and computer, with a copy ${ownServer ? 'on your server' : 'in BrewHive Cloud'} that only you can read.${ownServer ? '' : ' For now it takes a code from us.'}`}
      </p>
      <button type="button" className={ownServer ? 'btn btn-primary btn-block' : 'btn btn-block'} onClick={() => onOpen('on')}>
        {ownServer ? 'Turn on' : 'I have a code'}
      </button>
      <button type="button" className="btn btn-block" onClick={() => onOpen('join')}>
        I already use it on another device
      </button>
      {state?.removed && (
        <button type="button" className="btn btn-quiet btn-block" onClick={() => void unlinkDevice()}>
          OK, leave it off
        </button>
      )}
      {ownServer && !state && <p className="field-hint">On your own server, {ownServer}.</p>}
    </section>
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

/** Until the first sync is over: how far it is, and why if it stopped. */
function FirstStatus({ state, activity, action }: { state: SyncState; activity: SyncActivity; action: ReactNode }) {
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
      <div className="sync-top">
        <p className="sync-status" role="status">
          <span className="sync-dot sync-dot-wait" aria-hidden="true" />
          <strong>{stopped ? 'The first sync isn’t finished' : working && done !== null ? 'Syncing for the first time…' : 'Getting ready to sync…'}</strong>
        </p>
        {action}
      </div>
      {done !== null && <SyncProgress done={done} total={state.firstTotal ?? 0} />}
      {stopped ? <p className="muted">{stopped}</p> : done !== null && <p className="muted">You can use BrewHive meanwhile. Keep it open until this is done.</p>}
    </>
  );
}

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

function Status({ state, activity, action }: { state: SyncState; activity: SyncActivity; action: ReactNode }) {
  const { problem, tooBig, photos, photosHeld, photosWhy, photosLater } = activity;
  const [tone, title, detail] = statusOf(state, activity);
  return (
    <>
      <div className="sync-top">
        <p className="sync-status" role="status">
          <span className={`sync-dot sync-dot-${tone}`} aria-hidden="true" />
          <strong>{title}</strong>
          {tone === 'ok' && state.syncedAt && <small className="muted">Synced {sinceText(state.syncedAt)}</small>}
        </p>
        {action}
      </div>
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

/** The linked devices, asked for again once a sheet closes, as it may have linked or removed one. Null until they're here. */
function useDevices(state: SyncState, asked: unknown): { devices: SyncDevice[] | null; problem?: string; reload: () => void } {
  const [devices, setDevices] = useState<SyncDevice[] | null>(null);
  const [times, setTimes] = useState(0);
  const { problem, run } = useTry();
  useEffect(() => {
    let live = true;
    void run(async () => {
      const { devices: found, until } = await linkedDevices(deviceApi(state), state);
      if (!live) return;
      setDevices(found);
      // Another device may have added a code.
      if (until !== state.until) await changeSyncState(state.token, () => ({ until }));
    });
    return () => {
      live = false;
    };
  }, [state.token, asked, times]);
  return { devices, problem: problem?.text, reload: () => setTimes((n) => n + 1) };
}

/** `sheet` is the one that's open. */
function Linked({ state, sheet, onOpen }: { state: SyncState; sheet: Open; onOpen: (open: Open) => void }) {
  const activity = useSyncActivity();
  useEveryHalfMinute();
  const [removing, setRemoving] = useState<SyncDevice | null>(null);
  const clashes = state.clashes.length;
  const paused = activity.problem === 'paused';
  const over = isOver(state) && !paused;
  const { devices, problem, reload } = useDevices(state, sheet === null);
  const space = useSpace(state, !!activity.photos, paused);
  const number = ownServer ? undefined : space?.account;
  const again = (
    <button type="button" className="btn btn-small" disabled={activity.working} onClick={() => void syncAgain()}>
      {paused ? 'Check again' : 'Sync now'}
    </button>
  );
  return (
    <>
      <section className="card sync-card" aria-label="How it’s doing">
        {state.syncedAt || paused ? <Status state={state} activity={activity} action={again} /> : <FirstStatus state={state} activity={activity} action={again} />}
        {paused && !ownServer && (
          <a className="btn btn-primary btn-block" href={`mailto:${SUPPORT}?subject=${encodeURIComponent(`Paused account${number ? ` ${number}` : ''}`)}`}>
            Write to us
          </a>
        )}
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
        {!ownServer && !over && state.until !== undefined && (
          <ul className="cloud-list">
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
          </ul>
        )}
      </section>

      <section className="card sync-card sync-part" aria-labelledby="sync-devices">
        <h2 id="sync-devices">Devices</h2>
        {devices ? (
          <DeviceRows devices={devices} onRemove={setRemoving} />
        ) : (
          <ul className="cloud-list">
            <li>
              <span>
                {state.name}
                <small>This {deviceKind()}</small>
              </span>
            </li>
          </ul>
        )}
        {!devices && problem && <p className="field-hint">Your other devices can’t be shown right now. {problem}</p>}
        {!paused && (
          <button type="button" className="btn btn-block" onClick={() => onOpen('link')}>
            Link a device
          </button>
        )}
      </section>

      <section className="card sync-card sync-part" aria-labelledby="sync-back">
        <h2 id="sync-back">Getting things back</h2>
        <ul className="cloud-list">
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
          <li>
            <span>
              Backup files
              <small>Copies you keep yourself</small>
            </span>
            <Link to="/more?open=backups" className="btn btn-small" aria-label="Open backup files, in More">
              Open
            </Link>
          </li>
        </ul>
      </section>

      {((space && !paused) || number) && (
        <section className="card sync-card sync-part" aria-labelledby="sync-account">
          <h2 id="sync-account">Your account</h2>
          <ul className="cloud-list">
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
        </section>
      )}

      <button type="button" className="btn btn-quiet btn-block" onClick={() => onOpen('off')}>
        Turn off sync
      </button>
      {removing && <RemoveSheet account={state} device={removing} onRemoved={reload} onClose={() => setRemoving(null)} />}
    </>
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
