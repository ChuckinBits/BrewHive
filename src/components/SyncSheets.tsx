// Turning on sync and backup, linking another device, and getting back in with the recovery key.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { downloadFile } from '../db/backup.ts';
import { changeSyncState, deviceStore, keepPending, linkDevice, readPending, type SyncState } from '../db/syncDevice.ts';
import { saveSettings } from '../db/store.ts';
import type { StoreName } from '../db/idb.ts';
import { isDemo } from '../lib/demo.ts';
import { fmtDate, fmtDateShort, plural, today } from '../lib/format.ts';
import { QR_QUIET, qrCode, qrPath } from '../lib/qr.ts';
import { countOf, summarize } from '../lib/restorePlan.ts';
import { fromBase64Url } from '../lib/shortLink.ts';
import { api, countFirst, deviceApi, ownServer, syncAgain, syncPage, syncThisDevice, useSyncActivity, whyText } from '../lib/sync.ts';
import { join, linkedDevices, makeLinkCode, nameThisDevice, newAccount, recover, turnOn, type NewAccount, type SyncAccount } from '../lib/syncAccount.ts';
import { SyncError, type SyncDevice } from '../lib/syncApi.ts';
import { syncNow, type SyncWrite } from '../lib/syncEngine.ts';
import { planJoin, type JoinPlan } from '../lib/syncJoin.ts';
import { readRecoveryKey, recordKeys } from '../lib/syncKeys.ts';
import { daysLeft } from '../lib/syncTime.ts';
import { memoryDevice } from '../lib/syncMemory.ts';
import { ALSO, Change } from './RestoreSheet.tsx';
import { SITE_URL } from '../lib/version.ts';
import { Field, Sheet, toast } from './ui.tsx';

const NO_FILES = 'Saving files is switched off in this preview';
const TERMS_URL = `${SITE_URL}/terms.html#sync`;
const PRIVACY_URL = `${SITE_URL}/privacy.html#sync`;
export const serverName = ownServer ? 'your server' : 'BrewHive Cloud';

/** What kind of device this is: "phone", "tablet" or "computer". */
export function deviceKind(): 'phone' | 'tablet' | 'computer' {
  const ua = navigator.userAgent;
  // An iPad says it's a Mac, but has a touch screen.
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'tablet';
  return /iPhone|iPod|Android.*Mobile|Mobile/i.test(ua) ? 'phone' : 'computer';
}
const deviceName = () => deviceKind().replace(/^./, (c) => c.toUpperCase());

export const problemText = (e: unknown): string => {
  if (!(e instanceof SyncError)) console.error(e);
  return `${whyText(e instanceof SyncError ? e.why : 'failed')}${e instanceof SyncError && e.account ? ` Say that it’s about account ${e.account}.` : ''}`;
};

/** How far the first sync is, or the photos. Nothing until there's something to count. */
export function SyncProgress({ done, total, photos = false }: { done: number; total: number; photos?: boolean }) {
  // What's added meanwhile counts too.
  const of = Math.max(done, total);
  if (!of) return null;
  return (
    <div className="sync-progress">
      <div className="sync-bar" role="progressbar" aria-label={photos ? 'Photos' : 'First sync'} aria-valuemin={0} aria-valuemax={of} aria-valuenow={done}>
        <span style={{ width: `${(done / of) * 100}%` }} />
      </div>
      <p>
        <strong>
          {done} of {of}
        </strong>
        <span className="muted">{photos ? 'photos' : 'batches, entries and the rest'}</span>
      </p>
    </div>
  );
}

/** Runs something that can fail, keeping what to say about it. */
export function useTry() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ why: string; text: string } | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      if (!globalThis.crypto?.subtle) throw new SyncError('insecure');
      await work();
    } catch (e) {
      setProblem({ why: e instanceof SyncError ? e.why : 'failed', text: problemText(e) });
    }
    setBusy(false);
  };
  return { busy, problem, setProblem, run };
}
export const Problem = ({ text }: { text?: string }) =>
  text ? (
    <div className="form-error" role="alert">
      <p>{text}</p>
    </div>
  ) : null;

// --- The recovery key

/** Shows a new recovery key, and goes on once its last characters are typed back. */
export function KeyStep({ recoveryKey, label, busy, problem, onSaved }: { recoveryKey: string; label: string; busy: boolean; problem?: string; onSaved: () => void }) {
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(false);
  const last = recoveryKey.slice(-4);
  const save = () => {
    // Hosted previews cannot save files to the device.
    if (isDemo()) return toast(NO_FILES);
    const text = `BrewHive recovery key\n\n${recoveryKey}\n\nMade ${fmtDate(today())}, for sync and backup on ${ownServer ?? 'BrewHive Cloud'}.\nAnyone with this key can open your brew log, so keep it private.\nTo use it: BrewHive, More, Sync and backup, I already use it on another device, I only have my recovery key.\n`;
    downloadFile({ blob: new Blob([text], { type: 'text/plain' }), name: 'brewhive-recovery-key.txt' });
  };
  const check = () => {
    const same = typed.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1') === last;
    setWrong(!same);
    if (same) onSaved();
  };
  const fours = recoveryKey.split(' ');
  return (
    <div className="cloud-sheet">
      <p>
        If you lose all your devices, this key is the only way back to your brew log. <strong>We don’t have it and can’t reset it.</strong>
      </p>
      <p className="sync-key" aria-label="Recovery key">
        <span>{fours.slice(0, 4).join(' ')} </span>
        <span>{fours.slice(4).join(' ')}</span>
      </p>
      <div className="cloud-two">
        <button type="button" className="btn" onClick={save}>
          Save as a file
        </button>
        <button type="button" className="btn" onClick={() => (isDemo() ? toast('Printing is switched off in this preview') : window.print())}>
          Print
        </button>
      </div>
      <p className="field-hint">Keep it somewhere other than this device, such as a password manager or a drawer.</p>
      <Field label="Type its last 4 characters">
        <input type="text" className="sync-code-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      {wrong && <Problem text="That isn’t the end of this key. Look at the key you saved, not at this screen." />}
      <Problem text={problem} />
      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={check}>
        {busy ? 'One moment…' : label}
      </button>
      {createPortal(
        <div className="key-print">
          <h1>BrewHive recovery key</h1>
          <p className="sync-key">{recoveryKey}</p>
          <p>
            Made {fmtDate(today())}, for sync and backup on {ownServer ?? 'BrewHive Cloud'}. Anyone with this key can open your brew log, so keep it private.
          </p>
          <p>To use it: BrewHive, More, Sync and backup, I already use it on another device, I only have my recovery key.</p>
        </div>,
        document.body,
      )}
    </div>
  );
}

// --- Turning it on

const Tick = ({ title, children }: { title: string; children: ReactNode }) => (
  <Change tone="add" mark="✓" title={title} detail={String(children)} />
);

export function TurnOnSheet({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('');
  const [made, setMade] = useState<NewAccount | null>(null);
  const [step, setStep] = useState<'about' | 'key'>('about');
  const { busy, problem, setProblem, run } = useTry();
  useEffect(() => {
    // One whose answer was lost, or that was closed halfway.
    void readPending().then((p) => {
      if (!p) return;
      setCode((now) => now || p.code);
      setMade(p.made);
    });
  }, []);

  const next = () =>
    run(async () => {
      if (!code.trim()) return setProblem({ why: 'code', text: 'Type the code first.' });
      const account = made ?? (await newAccount());
      setMade(account);
      setStep('key');
    });
  const start = () =>
    run(async () => {
      await keepPending(code, made!);
      try {
        const { account, until } = await turnOn(api, code, made!);
        const name = deviceName();
        await linkDevice(account, { name, firstTotal: await countFirst(), keySavedOn: today(), until });
        void nameThisDevice(api.as(account.token), account, name).catch(() => {});
      } catch (e) {
        if (e instanceof SyncError && e.why === 'code') setStep('about');
        throw e;
      }
      onClose();
      toast('Sync and backup is on');
      void syncThisDevice();
    });

  if (step === 'key' && made)
    return (
      <Sheet title="Save your recovery key" onClose={() => !busy && onClose()}>
        <KeyStep recoveryKey={made.recoveryKey} label="I saved it, turn on" busy={busy} problem={problem?.text} onSaved={() => void start()} />
      </Sheet>
    );
  return (
    <Sheet title="Turn on sync and backup" onClose={onClose}>
      <form
        className="cloud-sheet restore"
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
      >
        <ul className="version-diff restore-changes">
          <Tick title="The same log on every device">Batches, recipes, cellar, photos and the rest. It still works offline.</Tick>
          <Tick title="Locked before it leaves">{ownServer ? 'Your server keeps a copy it can’t open. Only your devices and your recovery key can.' : 'We keep a copy we can’t open. Only your devices and your recovery key can.'}</Tick>
          <Tick title="30 days to change your mind">Go back to how your log was before any of the last 30 days.</Tick>
        </ul>
        {!ownServer && (
          <p className="warning" role="note">
            <strong>It’s still being tested.</strong> Keep saving backup files too.
          </p>
        )}
        <Field label={ownServer ? 'Your server’s code' : 'Cloud code'} hint={isDemo() ? 'Any code works in this preview. With PAUSED, it’s paused after a few seconds, and with ENDED its time has run out.' : ownServer ? 'The SYNC_CODE it was started with.' : 'From your invitation. No email or password needed.'}>
          <input type="text" className="sync-code-input" autoComplete="off" autoCapitalize={ownServer ? 'off' : 'characters'} spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        {!ownServer && (
          <p className="field-hint">
            For your own brew log only. By turning it on you agree to the{' '}
            <a href={TERMS_URL} target="_blank" rel="noreferrer">
              terms
            </a>
            . See also{' '}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
              what we store
            </a>
            .
          </p>
        )}
        <Problem text={problem?.text} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          Continue
        </button>
      </form>
    </Sheet>
  );
}

// --- A new code while it's on

export function AddCodeSheet({ state, onClose }: { state: SyncState; onClose: () => void }) {
  const [code, setCode] = useState('');
  const { busy, problem, setProblem, run } = useTry();
  const add = () =>
    run(async () => {
      if (!code.trim()) return setProblem({ why: 'code', text: 'Type the code first.' });
      const { days, until, again } = await deviceApi(state).addCode(code);
      await changeSyncState(state.token, () => ({ until }));
      onClose();
      toast(again ? 'That code was added before' : days ? `${plural(days, 'day')} added` : 'Sync has no end date now');
      // What waited while the time was over goes now.
      void syncAgain();
    });
  const over = !!state.until && daysLeft(state.until) < 0;
  return (
    <Sheet title="Add a code" onClose={() => !busy && onClose()}>
      <form
        className="cloud-sheet"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        {over ? (
          <p>The new code’s time starts today, and sync picks up where it left off.</p>
        ) : (
          <p>
            Your current time runs until <strong>{fmtDateShort(state.until!)}</strong>. The new code’s time starts when that ends, so you don’t lose any days.
          </p>
        )}
        <Field label="Cloud code" hint={isDemo() ? 'Any code adds a year in this preview.' : 'It covers all your linked devices. Your brew log and recovery key stay as they are.'}>
          <input type="text" className="sync-code-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Problem text={problem?.text} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'One moment…' : 'Add this code'}
        </button>
      </form>
    </Sheet>
  );
}

// --- Linking another device from this one

const WATCH_MS = 4000;

export function LinkCodeSheet({ state, onClose }: { state: SyncState; onClose: () => void }) {
  const [link, setLink] = useState<{ code: string; until: number } | null>(null);
  const [left, setLeft] = useState(0);
  const { problem, run } = useTry();
  const make = () =>
    run(async () => {
      const { code } = await makeLinkCode(deviceApi(state), state);
      // By this device's clock, which may not agree with the server's.
      setLink({ code, until: Date.now() + 10 * 60_000 });
      if (!import.meta.env.PROD && isDemo()) setTimeout(() => void import('../lib/syncDemo.ts').then((m) => m.pretendComputer(code)).catch(() => {}), 6000);
    });
  useEffect(() => {
    void make();
  }, []);
  useEffect(() => {
    if (!link) return;
    const tick = () => setLeft(Math.max(0, Math.round((link.until - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [link]);
  // Says so as soon as the other device has linked.
  useEffect(() => {
    if (!link) return;
    let before: Set<string> | null = null;
    const look = async () => {
      const { devices } = await linkedDevices(deviceApi(state), state);
      const added = before && devices.find((d) => !before!.has(d.id));
      before ??= new Set(devices.map((d) => d.id));
      if (!added) return;
      toast(`${added.name || 'The other device'} is linked`);
      void syncThisDevice();
      onClose();
    };
    void look().catch(() => {});
    const timer = setInterval(() => void look().catch(() => {}), WATCH_MS);
    return () => clearInterval(timer);
  }, [link]);

  const url = link ? `${syncPage()}/${link.code.replaceAll(' ', '')}` : '';
  const qr = useMemo(() => (url ? qrCode(url) : null), [url]);
  const size = (qr?.length ?? 0) + QR_QUIET * 2;
  return (
    <Sheet title="Link a device" onClose={onClose}>
      <div className="cloud-sheet">
        <p>
          On the other device, open BrewHive, tap <strong>Already have a brew log?</strong>, then <strong>Sync with another device</strong>, and type this code. Or scan it with the camera. If it’s been used there before, it’s under <strong>More</strong>, <strong>Sync and backup</strong>.
        </p>
        <Problem text={problem?.text} />
        {link && qr && left > 0 && (
          <>
            <svg className="cloud-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code that links a device" shapeRendering="crispEdges">
              <rect width={size} height={size} fill="#fff" />
              <path d={qrPath(qr)} fill="#000" />
            </svg>
            <p className="sync-key" aria-label="Link code">
              {link.code}
            </p>
            <p className="field-hint sync-center">
              Works once, for the next {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}. Only show it to your own devices.
              {isDemo() && ' In this preview, a pretend computer links in a few seconds.'}
            </p>
            <p className="field-hint sync-center">On an iPhone with BrewHive on its Home Screen, type the code there. Scanning opens Safari, which keeps its own brew log.</p>
          </>
        )}
        {link && left === 0 && <p>That code has run out.</p>}
        {(problem || (link && left === 0)) && (
          <button type="button" className="btn btn-primary btn-block" onClick={() => void make()}>
            {problem ? 'Try again' : 'Get a new code'}
          </button>
        )}
        <button type="button" className="btn btn-block" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}

// --- Linking this device, by code or recovery key

interface Joining {
  account: SyncAccount;
  name: string;
  recovered: boolean;
  /** The records in the synced brew log. */
  there: string[];
  plan: JoinPlan;
  devices: SyncDevice[];
}

/** `code` is one that was scanned. `onLinked` is called once this device is linked, before the sheet closes. */
export function JoinSheet({ code: scanned = '', onLinked, onSaveFirst, onClose }: { code?: string; onLinked?: () => Promise<void>; onSaveFirst: () => void; onClose: () => void }) {
  const [way, setWay] = useState<'code' | 'key'>('code');
  const [code, setCode] = useState(scanned.replace(/(.{4})(?=.)/g, '$1 '));
  const [key, setKey] = useState('');
  const [name, setName] = useState(deviceName);
  const [joining, setJoining] = useState<Joining | null>(null);
  const [linked, setLinked] = useState(false);
  /** Records looked at so far, then how many the first sync has. Null until the code or key has worked. */
  const [getting, setGetting] = useState<{ seen: number } | { total: number } | null>(null);
  const { done } = useSyncActivity();
  // It's null again once the sync is over, a moment before this closes.
  const lastDone = useRef(0);
  lastDone.current = done ?? lastDone.current;
  const file = useRef<HTMLInputElement>(null);
  const { busy, problem, setProblem, run } = useTry();

  const finish = async (j: Joining) => {
    // Its mode comes along with the rest, so there's nothing to choose.
    await saveSettings({ welcomed: true });
    const total = await countFirst(j.there);
    setGetting({ total });
    await linkDevice(j.account, { name: j.name, firstTotal: total });
    const result = await syncThisDevice();
    await onLinked?.();
    if (!result) toast('Linked. The rest comes in by itself.');
  };
  const go = () =>
    run(async () => {
      const recovered = way === 'key';
      const account = recovered ? await recover(api, key) : await join(api, code);
      const mine = api.as(account.token);
      try {
        const called = name.trim() || deviceName();
        await nameThisDevice(mine, account, called);
        const { devices } = await linkedDevices(mine, account);
        // Everything is looked at before any of it is saved here.
        const there = memoryDevice();
        setGetting({ seen: 0 });
        const looking = {
          ...there,
          async save(write: SyncWrite) {
            const saved = await there.save(write);
            setGetting({ seen: there.records.size });
            return saved;
          },
        };
        await syncNow(looking, mine, await recordKeys(fromBase64Url(account.dataKey)));
        const here = await deviceStore(account.token).read();
        const next: Joining = { account, name: called, recovered, there: [...there.records.keys()], devices: devices.filter((d) => !d.me), plan: planJoin(here.records, there.records, here.staysHere) };
        if (next.plan.empty) {
          await finish(next);
          setLinked(true);
          if (!recovered) {
            toast(`This ${deviceKind()} is linked`);
            return onClose();
          }
        }
        setGetting(null);
        setJoining(next);
      } catch (e) {
        setGetting(null);
        // The code is used up, so what was half linked goes too.
        void mine.removeDevice('me').catch(() => {});
        throw e;
      }
    });
  const put = () =>
    run(async () => {
      await finish(joining!);
      if (joining!.recovered) return setLinked(true);
      toast(`This ${deviceKind()} is linked`);
      onClose();
    });
  const cancel = () => {
    if (busy) return;
    if (joining && !linked) void api.as(joining.account.token).removeDevice('me').catch(() => {});
    onClose();
  };
  const readFile = async (picked: File | undefined) => {
    const text = picked && picked.size < 100_000 ? await picked.text().catch(() => '') : '';
    const found = text.match(/(?:[0-9A-Z]{4}[ -]?){6}[0-9A-Z]{4}/g) ?? [];
    for (const k of found) {
      if (!(await readRecoveryKey(k))) continue;
      setProblem(null);
      return setKey(k);
    }
    setProblem({ why: 'file', text: 'There’s no recovery key in that file.' });
  };

  if (getting && busy)
    return (
      <Sheet title={way === 'key' ? 'Use your recovery key' : 'Link this device'} onClose={cancel}>
        <div className="cloud-sheet">
          <p role="status">
            <strong>Getting your brew log…</strong>
          </p>
          {'total' in getting ? <SyncProgress done={lastDone.current} total={getting.total} /> : getting.seen > 0 && <p className="muted">{getting.seen} found so far</p>}
          <p className="muted">Keep BrewHive open until this is done.</p>
        </div>
      </Sheet>
    );
  if (joining && linked) return <WelcomeBackSheet joining={joining} onClose={onClose} />;
  if (joining) {
    const { plan } = joining;
    return (
      <Sheet title="Put these together?" onClose={cancel}>
        <div className="restore">
          <p>This {deviceKind()} already has a brew log. All your devices will end up with everything.</p>
          <h3>From your synced brew log</h3>
          <Counts counts={plan.counts} />
          <h3>What happens</h3>
          <ul className="version-diff restore-changes">
            {plan.here.length > 0 && <Change tone="add" mark="+" title={`${countOf(plan.here)} added here`} detail={summarize(plan.here)} />}
            {plan.there.length > 0 && <Change tone="add" mark="+" title={`${countOf(plan.there)} added to your other devices`} detail={summarize(plan.there)} />}
            {plan.both.length > 0 && <Change tone="change" mark="~" title={`${countOf(plan.both)} on both`} detail={`${summarize(plan.both)}: the newer copy is kept`} />}
            {plan.deleted.length > 0 && <Change tone="remove" mark="−" title={`${countOf(plan.deleted)} deleted here`} detail={`${summarize(plan.deleted)}: deleted later on another device`} />}
            <Change tone="same" mark="=" rest="Units, mode and categories come from your other devices" detail="Theme and list views stay as they are here." />
          </ul>
          <Problem text={problem?.text} />
          <div className="make-mine">
            <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void put()}>
              {busy ? 'Putting them together…' : 'Put them together'}
            </button>
            <button type="button" className="btn btn-block" disabled={busy} onClick={onSaveFirst}>
              Save a backup of this {deviceKind()} first
            </button>
          </div>
        </div>
      </Sheet>
    );
  }

  const nameField = (
    <Field label="Name this device">
      <input type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
    </Field>
  );
  const submit = {
    className: 'cloud-sheet',
    onSubmit: (e: React.FormEvent) => {
      e.preventDefault();
      void go();
    },
  };
  if (way === 'key')
    return (
      <Sheet title="Use your recovery key" onClose={cancel}>
        <form {...submit}>
          <p>For when you don’t have a linked device any more. Everything in your last sync comes back.</p>
          <Field label="Recovery key">
            <textarea className="sync-code-input" rows={2} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          {nameField}
          <Problem text={problem?.why === 'mistyped' ? 'That key has a mistake in it. It’s 28 letters and digits, so check it against the one you saved.' : problem?.text} />
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Getting it…' : 'Get my brew log back'}
          </button>
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => file.current?.click()}>
            Open the file I saved
          </button>
          <input name="key-file" ref={file} type="file" accept="text/plain,.txt" className="visually-hidden" tabIndex={-1} aria-label="Recovery key file" onChange={(e) => void readFile(e.target.files?.[0])} />
          <p className="field-hint">No key and no linked device? Then nobody can open the copy, including us. A backup file you saved still works.</p>
        </form>
      </Sheet>
    );
  return (
    <Sheet title="Link this device" onClose={cancel}>
      <form {...submit}>
        <Field label="Code from your other device" hint={isDemo() ? 'In this preview, type BREW BREW BREW.' : 'On the other device: More, Sync and backup, Link a device.'}>
          <input type="text" className="sync-code-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        {nameField}
        <Problem text={problem?.why === 'mistyped' ? 'A code has 12 letters and digits. Check it against your other device.' : problem?.text} />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Linking…' : 'Link'}
        </button>
        <button
          type="button"
          className="btn btn-block"
          disabled={busy}
          onClick={() => {
            setProblem(null);
            setWay('key');
          }}
        >
          I only have my recovery key
        </button>
      </form>
    </Sheet>
  );
}

function Counts({ counts }: { counts: Partial<Record<StoreName, number>> }) {
  return (
    <div className="stats stats-3">
      {(
        [
          ['batches', 'Batches'],
          ['recipes', 'Recipes'],
          ['cellar', 'Cellar'],
        ] as const
      ).map(([store, label]) => (
        <div className="stat" key={store}>
          <span className="stat-value">{counts[store] ?? 0}</span>
          <span className="stat-label">{label}</span>
        </div>
      ))}
    </div>
  );
}

/** Everything's back: what there is, and the devices it was on before. */
function WelcomeBackSheet({ joining, onClose }: { joining: Joining; onClose: () => void }) {
  const { counts } = joining.plan;
  const [devices, setDevices] = useState(joining.devices);
  const [removing, setRemoving] = useState<SyncDevice | null>(null);
  const also = ALSO.flatMap(([store, one, many]) => (counts[store] && store !== 'cellar' ? [plural(counts[store], one, many)] : []));
  return (
    <Sheet title="Welcome back" onClose={onClose}>
      <div className="restore">
        <p>Your brew log is back on this {deviceKind()}, and it syncs from now on.</p>
        <Counts counts={counts} />
        {also.length > 0 && <p className="muted restore-also">Also {also.length > 1 ? `${also.slice(0, -1).join(', ')} and ${also.at(-1)}` : also[0]}.</p>}
        {devices.length > 0 && (
          <>
            <h3>Your old devices</h3>
            <DeviceRows devices={devices} onRemove={setRemoving} />
            <p className="field-hint">Remove any that are lost or stolen.</p>
          </>
        )}
        <div className="make-mine">
          <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
      {removing && <RemoveSheet account={joining.account} device={removing} onRemoved={() => setDevices(devices.filter((d) => d.id !== removing.id))} onClose={() => setRemoving(null)} />}
    </Sheet>
  );
}

// --- The linked devices

const seenText = (day: string) => (day === new Date().toISOString().slice(0, 10) ? 'Last here today' : `Last here ${fmtDateShort(day)}`);

export function DeviceRows({ devices, onRemove }: { devices: SyncDevice[]; onRemove: (device: SyncDevice) => void }) {
  return (
    <ul className="cloud-list">
      {devices.map((d) => (
        <li key={d.id}>
          <span>
            {d.name || 'A device with no name'}
            <small>{d.me ? `This ${deviceKind()}` : seenText(d.seen)}</small>
          </span>
          {!d.me && (
            <button type="button" className="btn btn-small" aria-label={`Remove ${d.name || 'the device with no name'}`} onClick={() => onRemove(d)}>
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function RemoveSheet({ account, device, onRemoved, onClose }: { account: SyncAccount; device: SyncDevice; onRemoved: () => void; onClose: () => void }) {
  const { busy, problem, run } = useTry();
  const name = device.name || 'this device';
  const remove = () =>
    run(async () => {
      await api.as(account.token).removeDevice(device.id);
      toast(`${device.name || 'The device'} is removed`);
      onRemoved();
      onClose();
    });
  return (
    <Sheet title={`Remove ${name}?`} onClose={onClose}>
      <div className="cloud-sheet">
        <p>It stops syncing right away and can’t link again without a code or your recovery key.</p>
        <p className="warning" role="note">
          <strong>What’s already on it stays on it.</strong> We can’t erase a device from here. If it was stolen, use Find My iPhone or Find Hub for that. If your recovery key was on it, make a new one too.
        </p>
        <Problem text={problem?.text} />
        <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove()}>
          Remove
        </button>
        <button type="button" className="btn btn-block" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
