// BrewHive Cloud Sharing: making a recipe's short link, showing it with its QR code, and the row on a
// recipe or batch that lists the ones it has. Share's Link tab (ShareLink.tsx) is where they're made.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { downloadFile } from '../db/backup.ts';
import { batches, changeShortLinks, recipes } from '../db/store.ts';
import type { ShortLink } from '../db/types.ts';
import { Icon } from '../icons/Icon.tsx';
import { canvasBlob } from '../lib/card.ts';
import { CloudError, deleteShortLink, linkUrl, listingOf, makePublicLink, makeShortLink, setListed, type ListingStatus } from '../lib/cloud.ts';
import { isDemo } from '../lib/demo.ts';
import { fmtDateShort, plural, toLocalMinute } from '../lib/format.ts';
import { QR_QUIET, qrCode, qrPath } from '../lib/qr.ts';
import { Link, navigate } from '../lib/router.tsx';
import { fileSlug } from '../lib/share.ts';
import { Sheet, toast } from './ui.tsx';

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

interface Listing {
  /** The link it's about. */
  secret: string;
  /** Null until the server has answered, or when it couldn't be asked. */
  status: ListingStatus | null;
  busy: boolean;
  problem: { title?: string; text: string } | null;
}

/**
 * Whether a link that isn't encrypted is in Public Recipes, as the server says, and changing it. `start`
 * lists it as soon as the link is there. `set` says whether it worked.
 */
export function useListing(link: ShortLink | undefined, start = false) {
  const [last, setLast] = useState<Listing | null>(null);
  // What's known about another link says nothing about this one.
  const now: Listing = link && last?.secret === link.secret ? last : { secret: '', status: null, busy: !!link, problem: null };
  const run = async (about: ShortLink, ask: () => Promise<ListingStatus>, changing: boolean): Promise<boolean> => {
    const { secret } = about;
    const keep = (part: Partial<Listing>) => setLast((l) => ({ ...(l?.secret === secret ? l : { secret, status: null, busy: true, problem: null }), ...part }));
    keep({ busy: true, problem: null });
    try {
      const status = await ask();
      keep({ status, busy: false });
      if (changing && !(status.listed && status.state === 'hidden')) toast(status.listed ? 'Added to Public Recipes' : 'Taken off Public Recipes');
      return true;
    } catch (e) {
      keep({ problem: { title: e instanceof CloudError ? e.title : undefined, text: problemOf(e) }, busy: false });
      return false;
    }
  };
  useEffect(() => {
    if (link) void run(link, () => (start ? setListed(link, true) : listingOf(link)), start);
    // Once for each link: what happens later is up to whoever taps.
  }, [link?.secret]);
  return { status: now.status, busy: now.busy, problem: now.problem, set: async (on: boolean) => !!link && run(link, () => setListed(link, on), true) };
}

export const HIDDEN = 'Hidden from Public Recipes after reports, until we’ve looked';

export function ListingProblem({ problem }: { problem: { title?: string; text: string } }) {
  return (
    <div className="form-error" role="alert">
      {problem.title && <strong>{problem.title}</strong>}
      <p>{problem.text}</p>
    </div>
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

const kindOf = (link: ShortLink) => (link.public ? 'shows a preview' : 'encrypted');
const madeOn = (link: ShortLink) => fmtDateShort(toLocalMinute(link.madeAt));

/** Under a link with a preview in the list. One that can't be listed now, such as a batch's, can still come off if it is. */
function ListingLine({ link, canList }: { link: ShortLink; canList: boolean }) {
  const { status, busy, problem, set } = useListing(link);
  const off = status?.state === 'off';
  if (!canList && !off && !status?.listed) return null;
  return (
    <div className="cloud-listing">
      {status && (
        <span>
          {off ? 'Kept off Public Recipes after a report' : !status.listed ? 'Not in Public Recipes' : status.state === 'hidden' ? HIDDEN : 'In Public Recipes'}
          {!off && (
            <button type="button" className="text-button" disabled={busy} onClick={() => void set(!status.listed)}>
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
  if (!owner.links.length) return null;
  return (
    <>
      <button type="button" className="card more-link cloud-row" onClick={() => setOpen(true)}>
        <span className="more-link-text">
          <strong>BrewHive Cloud Sharing</strong>
          <span className="muted">{plural(owner.links.length, 'short link')}</span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
      {open && <LinksSheet title="BrewHive Cloud Sharing" owner={owner} name={name} canList={owner.kind === 'recipe'} onClose={() => setOpen(false)} />}
    </>
  );
}

export interface NamedOwner extends LinkOwner {
  name: string;
}

/** Every recipe and batch with short links, the one with the newest link first. */
export async function linkOwners(): Promise<NamedOwner[]> {
  const owners: NamedOwner[] = [
    ...(await recipes.list()).map((r) => ({ kind: 'recipe' as const, id: r.id, name: r.name, links: r.shortLinks ?? [] })),
    ...(await batches.list()).map((b) => ({ kind: 'batch' as const, id: b.id, name: b.name, links: b.shortLinks ?? [] })),
  ].filter((o) => o.links.length);
  const newest = (o: NamedOwner) => Math.max(...o.links.map((l) => Date.parse(l.madeAt) || 0));
  return owners.sort((a, b) => newest(b) - newest(a));
}

/** In More: every recipe and batch with short links, each going to its page and its links. `canList` is off with the switch. */
export function AllLinks({ owners, canList }: { owners: NamedOwner[]; canList: boolean }) {
  const [openId, setOpenId] = useState('');
  // Gone once its last link is deleted, and its sheet with it.
  const open = owners.find((o) => o.id === openId);
  if (!owners.length) return null;
  const pageOf = (o: LinkOwner) => `/${o.kind === 'recipe' ? 'recipes' : 'batches'}/${o.id}`;
  return (
    <div>
      <h3 className="cloud-head">Your short links</h3>
      <ul className="cloud-list">
        {owners.map((o) => (
          <li key={o.id}>
            <span>
              <Link to={pageOf(o)}>{o.name}</Link>
              <small>
                {o.kind === 'recipe' ? 'Recipe' : 'Batch'} · {plural(o.links.length, 'link')}
              </small>
            </span>
            <button type="button" className="btn btn-small" aria-label={`Links for ${o.name}`} onClick={() => setOpenId(o.id)}>
              Links
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <LinksSheet title={open.name} owner={open} name={open.name} canList={canList && open.kind === 'recipe'} onClose={() => setOpenId('')}>
          <button type="button" className="btn btn-block cloud-open" onClick={() => navigate(pageOf(open))}>
            Open the {open.kind}
          </button>
        </LinksSheet>
      )}
    </div>
  );
}

/** The short links of one recipe or batch: their QR codes, deleting them, and Public Recipes. */
function LinksSheet({ title, owner, name, canList, onClose, children }: { title: string; owner: LinkOwner; name: string; canList: boolean; onClose: () => void; children?: ReactNode }) {
  const [showing, setShowing] = useState<ShortLink | null>(null);
  const [deleting, setDeleting] = useState<ShortLink | null>(null);
  const { links } = owner;
  return (
    <>
      <Sheet title={title} onClose={onClose}>
        <h3 className="cloud-head">Short links</h3>
        <ul className="cloud-list">
          {links.map((l) => (
            <li key={l.secret}>
              <span>
                {l.version !== undefined ? `v${l.version}, ${kindOf(l)}` : l.public ? 'Shows a preview' : 'Encrypted'}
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
              {l.public && <ListingLine link={l} canList={canList} />}
            </li>
          ))}
        </ul>
        {children}
      </Sheet>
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
