// BrewHive Cloud Sharing: making a recipe's short link, showing it with its QR code, and the row on a
// recipe or batch that lists the ones it has. Share's Link tab (ShareLink.tsx) is where they're made.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { downloadFile } from '../db/backup.ts';
import { changeShortLinks } from '../db/store.ts';
import type { ShortLink } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { canvasBlob } from '../lib/card.ts';
import { CloudError, deleteShortLink, linkUrl, listingOf, makePublicLink, makeShortLink, setListed, type ListingStatus } from '../lib/cloud.ts';
import { isDemo } from '../lib/demo.ts';
import { fmtDateShort, plural, toLocalMinute } from '../lib/format.ts';
import { QR_QUIET, qrCode, qrPath } from '../lib/qr.ts';
import { fileSlug } from '../lib/share.ts';
import { Sheet, Switch, toast } from './ui.tsx';

/** The recipe or batch the links are kept with. */
export interface LinkOwner {
  kind: 'recipe' | 'batch';
  id: string;
  links: ShortLink[];
}

export const problemOf = (e: unknown): string => {
  if (!(e instanceof CloudError)) console.error(e);
  return e instanceof CloudError ? e.message : 'Something went wrong. Try again.';
};

/**
 * Whether a public link is in Public Recipes, as the server says, and changing it. `start` lists it
 * right away. `status` is null until the server has answered, or when it couldn't be asked.
 */
function useListing(link: ShortLink, start = false) {
  const [status, setStatus] = useState<ListingStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState<{ title?: string; text: string } | null>(null);
  const run = async (ask: Promise<ListingStatus>, changing: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      const now = await ask;
      setStatus(now);
      if (changing && !(now.listed && now.state === 'hidden')) toast(now.listed ? 'Added to Public Recipes' : 'Taken off Public Recipes');
    } catch (e) {
      setProblem({ title: e instanceof CloudError ? e.title : undefined, text: problemOf(e) });
    }
    setBusy(false);
  };
  useEffect(() => {
    void run(start ? setListed(link, true) : listingOf(link), start);
    // Once for each link: what happens later is up to whoever taps.
  }, [link.secret]);
  return { status, busy, problem, set: (on: boolean) => void run(setListed(link, on), true) };
}

const HIDDEN = 'Hidden from Public Recipes after reports, until we’ve looked';
const LIST_HINT = 'Adds it right away, for anyone to find on brewhive.app and in the app. Off, only people with the link can.';
const LISTED = 'It’s in Public Recipes, where anyone can find it. Turn this off to take it off the list. The link keeps working.';
const ADDING = 'Adding it…';

function ListingProblem({ problem }: { problem: { title?: string; text: string } }) {
  return (
    <div className="form-error" role="alert">
      {problem.title && <strong>{problem.title}</strong>}
      <p>{problem.text}</p>
    </div>
  );
}

/**
 * "List in Public Recipes", under Make public, with what the server says when a recipe can't be listed.
 * Turning it on lists the recipe right away. That takes a public link, so without one `onWanted` makes it,
 * and it's listed as soon as it's there (`wanted`).
 */
export function PublicRecipesSwitch({ link, wanted, onWanted }: { link?: ShortLink; wanted: boolean; onWanted: (on: boolean) => void }) {
  return link ? <ListSwitch key={link.secret} link={link} start={wanted} /> : <Switch label="List in Public Recipes" hint={wanted ? ADDING : LIST_HINT} on={wanted} onChange={onWanted} />;
}

function ListSwitch({ link, start: wanted }: { link: ShortLink; start: boolean }) {
  // As it was when the link came: the choice is used once, so a link taken off the list stays off.
  const [start] = useState(wanted);
  const { status, busy, problem, set } = useListing(link, start);
  const on = busy && !status ? start : !!status?.listed;
  const hint = busy && on && !status ? ADDING : !status?.listed ? LIST_HINT : status.state === 'hidden' ? `${HIDDEN}.` : LISTED;
  return (
    <>
      <Switch label="List in Public Recipes" hint={hint} on={on} onChange={(want) => !busy && set(want)} />
      {problem && (
        <>
          <ListingProblem problem={problem} />
          <p className="field-hint">Your public link still works.</p>
        </>
      )}
    </>
  );
}

/** A link, its QR code and what to do with them. */
export function LinkView({ link, name, onCopy, children }: { link: ShortLink; name: string; onCopy?: () => void; children?: ReactNode }) {
  const url = linkUrl(link);
  const code = useMemo(() => qrCode(url), [url]);
  const size = code.length + QR_QUIET * 2;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch {
      toast('Copying isn’t allowed here.');
    }
  };
  const save = async () => {
    // Hosted previews cannot save files to the device.
    if (isDemo()) return toast('Saving files is switched off in this preview');
    // Whole pixels for each square, so it stays sharp when printed.
    const scale = Math.ceil(1200 / size);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * scale;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#000';
    code.forEach((row, y) => row.forEach((dark, x) => dark && c.fillRect((x + QR_QUIET) * scale, (y + QR_QUIET) * scale, scale, scale)));
    downloadFile({ blob: await canvasBlob(canvas), name: `${fileSlug(name)}-qr.png` });
  };
  return (
    <>
      <svg className="cloud-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`QR code for ${name}`} shapeRendering="crispEdges">
        <rect width={size} height={size} fill="#fff" />
        <path d={qrPath(code)} fill="#000" />
      </svg>
      <p className="cloud-link">{url.replace('https://', '')}</p>
      <div className="cloud-two">
        <button type="button" className="btn btn-primary" onClick={onCopy ?? (() => void copy())}>
          <Icon name="copy" size={20} />
          Copy short link
        </button>
        <button type="button" className="btn" onClick={() => void save()}>
          <Icon name="download" size={20} />
          Save QR code
        </button>
      </div>
      {children}
      {isDemo() && <p className="field-hint">This preview keeps its links in this browser, so they don’t open anywhere else. To try one, copy it, then paste it under Recipes, Import a recipe.</p>}
    </>
  );
}

/**
 * Makes a short link for a recipe's code and keeps it with the recipe or batch. `onShared` marks the
 * recipe as shared, before the link is kept with it.
 */
export async function makeAndKeep(owner: LinkOwner, recipe: { code: string; contents: string; version?: number }, isPublic: boolean, onShared: () => void | Promise<void>): Promise<ShortLink> {
  const { code, contents, version } = recipe;
  const made = await (isPublic ? makePublicLink : makeShortLink)(code, { contents, ...(version !== undefined ? { version } : {}) });
  try {
    await onShared();
    if (!(await changeShortLinks(owner.kind, owner.id, (links) => [made, ...links]))) throw new Error('The recipe is gone');
  } catch (e) {
    // A link this device couldn't keep could never be deleted, so it doesn't stay.
    await deleteShortLink(made).catch(() => {});
    throw e;
  }
  return made;
}

const kindOf = (link: ShortLink) => (link.public ? 'public' : 'encrypted');
const madeOn = (link: ShortLink) => fmtDateShort(toLocalMinute(link.madeAt));

/** Under a public link in the list. */
function ListingLine({ link }: { link: ShortLink }) {
  const { status, busy, problem, set } = useListing(link);
  const off = status?.state === 'off';
  return (
    <div className="cloud-listing">
      {status && (
        <span>
          {off ? 'Kept off Public Recipes after a report' : !status.listed ? 'Not in Public Recipes' : status.state === 'hidden' ? HIDDEN : 'In Public Recipes'}
          {!off && (
            <button type="button" className="text-button" disabled={busy} onClick={() => set(!status.listed)}>
              {status.listed ? 'Take off the list' : 'List it'}
            </button>
          )}
        </span>
      )}
      {problem && <ListingProblem problem={problem} />}
    </div>
  );
}

/** On a recipe or batch with short links, one row that opens the list of them. */
export function CloudLinksRow({ owner, name }: { owner: LinkOwner; name: string }) {
  const [open, setOpen] = useState(false);
  const [showing, setShowing] = useState<ShortLink | null>(null);
  const [deleting, setDeleting] = useState<ShortLink | null>(null);
  const { links } = owner;
  if (!links.length) return null;
  return (
    <>
      <button type="button" className="card more-link cloud-row" onClick={() => setOpen(true)}>
        <span className="more-link-text">
          <strong>BrewHive Cloud Sharing</strong>
          <span className="muted">{plural(links.length, 'short link')}</span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
      {open && (
        <Sheet title="BrewHive Cloud Sharing" onClose={() => setOpen(false)}>
          <h3 className="cloud-head">Short links</h3>
          <ul className="cloud-list">
            {links.map((l) => (
              <li key={l.secret}>
                <span>
                  {l.version !== undefined ? `v${l.version}, ${kindOf(l)}` : l.public ? 'Public' : 'Encrypted'}
                  <small>
                    Made {madeOn(l)}
                    {/* Two of a version from one day look the same: the end of the link tells them apart. */}
                    {links.some((o) => o !== l && o.version === l.version && !o.public === !l.public && madeOn(o) === madeOn(l)) && `, ends in ${l.secret.slice(-4)}`}
                  </small>
                </span>
                <button type="button" className="btn btn-small" onClick={() => setShowing(l)}>
                  QR code
                </button>
                <button type="button" className="btn btn-small" onClick={() => setDeleting(l)}>
                  Delete
                </button>
                {l.public && <ListingLine link={l} />}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {showing && (
        <Sheet title="Short link" onClose={() => setShowing(null)}>
          <div className="cloud-sheet">
            <p>
              For <strong>{name}</strong>
              {showing.version !== undefined && ` v${showing.version}`}.
            </p>
            <LinkView link={showing} name={name} />
          </div>
        </Sheet>
      )}
      {deleting && <DeleteLinkSheet owner={owner} link={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function DeleteLinkSheet({ owner, link, onClose }: { owner: LinkOwner; link: ShortLink; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteShortLink(link);
      await changeShortLinks(owner.kind, owner.id, (links) => links.filter((l) => l.secret !== link.secret));
      toast('Short link deleted');
      onClose();
    } catch (e) {
      setError(problemOf(e));
      setBusy(false);
    }
  };
  return (
    <Sheet title="Delete this short link?" onClose={onClose}>
      <p>It stops working everywhere, including on any QR codes you’ve printed.</p>
      <p>
        People who already added the recipe keep it, and your own {owner.kind} stays. This can’t be undone.
      </p>
      {link.public && <p>If it’s in Public Recipes, it goes from there too. Chats may keep showing a preview they already made.</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void remove()}>
          {busy ? 'Deleting…' : 'Delete link'}
        </button>
      </div>
    </Sheet>
  );
}

/** For deleting a recipe or batch, or erasing everything: its links outlive it, and so do what they show. */
export function linksStayText(count: number, what: string): string {
  if (!count) return '';
  return count === 1 ? ` ${what} short link keeps working, and can’t be deleted afterwards. To stop it, delete the link first.` : ` ${what} ${count} short links keep working, and can’t be deleted afterwards. To stop them, delete the links first.`;
}
