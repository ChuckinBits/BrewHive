// Adding photos: pick one or more (on a phone, take one or choose from the library), see the
// chosen quality zoomed in to real pixels, where Standard, Sharp and Full actually differ, and add.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { photos as photoStore, saveSettings, useSettings } from '../db/store.ts';
import { PHOTO_QUALITIES, type Photo, type PhotoQuality } from '../db/types.ts';
import { nowLocal, plural } from '../lib/format.ts';
import { fitSize, formatBytes, keepStorage, loadImage, shrinkPhoto } from '../lib/photos.ts';
import { Icon } from '../icons/Icon.tsx';
import { Sheet, toast } from './ui.tsx';

/** A photo ready to save: the JPEG at its quality, and its thumbnail. */
export interface ReadyPhoto {
  blob: Blob;
  thumb: Blob;
  width: number;
  height: number;
  quality: PhotoQuality;
}

/** What new photos belong to. */
export type PhotoTarget = Partial<Pick<Photo, 'batchId' | 'eventId' | 'cellarId' | 'recipeId'>>;

/** Saves photos made ready in the sheet, for what they belong to. Returns the saved records. */
export async function savePhotos(ready: ReadyPhoto[], target: PhotoTarget): Promise<Photo[]> {
  const saved: Photo[] = [];
  for (const p of ready) {
    saved.push(
      await photoStore.save({
        batchId: target.batchId ?? null,
        eventId: target.eventId ?? null,
        cellarId: target.cellarId ?? null,
        recipeId: target.recipeId ?? null,
        blob: p.blob,
        thumb: p.thumb,
        width: p.width,
        height: p.height,
        bytes: p.blob.size,
        quality: p.quality,
        caption: '',
        takenAt: nowLocal(),
      }),
    );
  }
  // The first photo: ask the browser to keep BrewHive's data when space runs low.
  void keepStorage();
  return saved;
}

const HINTS: Record<PhotoQuality, string> = {
  standard: 'Good for most photos. Fine print may blur up close.',
  sharp: 'Reads small label print and hydrometer lines.',
  full: 'Every pixel as taken. Uses several times the space.',
};

const qualityLabel = (q: PhotoQuality) => PHOTO_QUALITIES.find((x) => x.id === q)?.label ?? 'Standard';

type Version = ReadyPhoto & { url: string };
interface Picked {
  file: File;
  img?: HTMLImageElement;
  versions: Partial<Record<PhotoQuality, Version>>;
  error?: string;
}

/**
 * The photos picked and their versions, each made only when it's wanted and only once: Standard
 * as a photo is shown, the others when they're compared or added.
 */
function usePicked(files: File[]) {
  const [picked, setPicked] = useState<Picked[]>(() => files.map((file) => ({ file, versions: {} })));
  const live = useRef(picked);
  live.current = picked;
  const making = useRef(new Map<string, Promise<Version | null>>());
  const urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      urls.current = [];
    },
    [],
  );
  // The photos as picked, to show straight away.
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const made = files.map((f) => URL.createObjectURL(f));
    setPreviews(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const update = (i: number, change: (p: Picked) => Picked) => setPicked((all) => all.map((x, n) => (n === i ? change(x) : x)));
  const make = (i: number, q: PhotoQuality): Promise<Version | null> => {
    const have = live.current[i]?.versions[q];
    if (have) return Promise.resolve(have);
    const key = `${i}:${q}`;
    const pending = making.current.get(key);
    if (pending) return pending;
    const job = (async () => {
      try {
        const img = live.current[i].img ?? (await loadImage(live.current[i].file));
        const made = await shrinkPhoto(img, q);
        const url = URL.createObjectURL(made.blob);
        urls.current.push(url);
        const version = { ...made, quality: q, url };
        update(i, (x) => ({ ...x, img, versions: { ...x.versions, [q]: version } }));
        return version;
      } catch (error) {
        update(i, (x) => ({ ...x, error: error instanceof Error ? error.message : "This photo can't be opened." }));
        return null;
      } finally {
        making.current.delete(key);
      }
    })();
    making.current.set(key, job);
    return job;
  };
  return { picked, previews, make };
}

const sizeOf = (v: Version | undefined) => (v ? formatBytes(v.blob.size) : null);

interface Props {
  files: File[];
  /** Called with the photos made ready; the sheet closes after. */
  onReady: (ready: ReadyPhoto[]) => void | Promise<void>;
  onClose: () => void;
  /** The add button's word: "Add" (the default) or "Use" for a single photo, such as a cover. */
  verb?: string;
}

/** The sheet itself, for photos already picked: the whole photo, its quality, and Compare qualities. */
export function PhotoSheet({ files, onReady, onClose, verb = 'Add' }: Props) {
  const settings = useSettings();
  const start = settings.photoQuality ?? 'standard';
  const { picked, previews, make } = usePicked(files);
  const [current, setCurrent] = useState(0);
  const [qualities, setQualities] = useState<PhotoQuality[]>(() => files.map(() => start));
  const [forAll, setForAll] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [saving, setSaving] = useState(false);
  // Settings may load a moment after the sheet opens: start from them until a quality is picked.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) setQualities((all) => all.map(() => start));
  }, [start, touched]);

  const shown = picked[current];
  const quality = qualities[current];
  // Make the quality the photo on show is set to, for its size (Standard, usually: the quickest).
  useEffect(() => {
    void make(current, quality);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, quality]);

  const choose = (q: PhotoQuality) => {
    setTouched(true);
    setQualities((all) => all.map((old, n) => (forAll || n === current ? q : old)));
  };
  const usable = picked.filter((p) => !p.error).length;

  const add = async () => {
    setSaving(true);
    try {
      const ready: ReadyPhoto[] = [];
      for (const [n, p] of picked.entries()) {
        if (p.error) continue;
        const made = await make(n, qualities[n]);
        if (made) ready.push({ blob: made.blob, thumb: made.thumb, width: made.width, height: made.height, quality: made.quality });
      }
      // The quality chosen last is where new photos start.
      if (qualities[current] !== start) await saveSettings({ photoQuality: qualities[current] });
      await onReady(ready);
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : "The photos couldn't be added.");
      setSaving(false);
    }
  };

  const size = sizeOf(shown.versions[quality]);
  return (
    <Sheet title={files.length === 1 ? 'Add photo' : 'Add photos'} onClose={onClose}>
      {picked.length > 1 && (
        <div className="photo-picks" role="group" aria-label="Photos">
          {picked.map((p, n) => (
            <button
              key={n}
              type="button"
              className={n === current ? 'photo-pick photo-pick-on' : 'photo-pick'}
              aria-pressed={n === current}
              aria-label={`Photo ${n + 1} of ${picked.length}`}
              onClick={() => setCurrent(n)}
            >
              {p.error || !previews[n] ? <Icon name="camera" size={20} /> : <img src={previews[n]} alt="" />}
            </button>
          ))}
        </div>
      )}

      <div className="photo-whole">
        {shown.error ? (
          <p className="photo-zoom-note" role="alert">
            {shown.error}
          </p>
        ) : previews[current] ? (
          <img src={previews[current]} alt={`Photo ${current + 1}`} draggable={false} />
        ) : null}
      </div>

      {!shown.error && (
        <div className="photo-quality-line">
          <span>
            <strong>{qualityLabel(quality)}</strong>
            <span className="muted"> · {size ?? 'working out its size…'}</span>
          </span>
          <button type="button" className="btn btn-small" onClick={() => setComparing(true)}>
            Compare qualities
          </button>
        </div>
      )}

      {picked.length > 1 && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={forAll}
            onChange={(e) => {
              setForAll(e.target.checked);
              if (e.target.checked) setQualities((all) => all.map(() => quality));
            }}
          />
          <span>Use {qualityLabel(quality)} for all {picked.length} photos</span>
        </label>
      )}

      <button type="button" className="btn btn-primary" disabled={saving || usable === 0} onClick={add}>
        {saving ? 'Adding…' : usable <= 1 ? `${verb} photo` : `${verb} ${plural(usable, 'photo')}`}
      </button>

      {comparing && (
        <CompareSheet
          photo={shown}
          index={current}
          make={make}
          quality={quality}
          onClose={() => setComparing(false)}
          onUse={(q) => {
            choose(q);
            setComparing(false);
          }}
        />
      )}
    </Sheet>
  );
}

/**
 * Comparing qualities: the photo zoomed in to real size, where they differ. Every quality is drawn
 * at the size Full would be (one image pixel to a screen pixel), so switching compares the same
 * spot. Each quality is made when it's tapped, one at a time.
 */
function CompareSheet({ photo, index, make, quality, onClose, onUse }: {
  photo: Picked;
  index: number;
  make: (i: number, q: PhotoQuality) => Promise<Version | null>;
  quality: PhotoQuality;
  onClose: () => void;
  onUse: (q: PhotoQuality) => void;
}) {
  const [looking, setLooking] = useState<PhotoQuality>(quality);
  const zoom = useRef<HTMLDivElement>(null);
  const centered = useRef(false);
  useEffect(() => {
    void make(index, looking);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looking]);

  const version = photo.versions[looking];
  const img = photo.img;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const displayWidth = img ? Math.round(fitSize(img.naturalWidth, img.naturalHeight, null).width / dpr) : undefined;

  // Start in the middle of the photo, once it's drawn at that size.
  useEffect(() => {
    const box = zoom.current;
    if (!box || !displayWidth || !version || centered.current) return;
    const center = () => {
      centered.current = true;
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
      box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
    };
    const image = box.querySelector('img');
    if (image && !image.complete) image.addEventListener('load', center, { once: true });
    else center();
  }, [displayWidth, version]);

  return (
    <Sheet title="Compare qualities" onClose={onClose}>
      <div className="photo-zoom" ref={zoom}>
        {photo.error ? (
          <p className="photo-zoom-note" role="alert">
            {photo.error}
          </p>
        ) : version && displayWidth ? (
          <img src={version.url} alt={`${qualityLabel(looking)}, zoomed in`} style={{ width: displayWidth, maxWidth: 'none' }} draggable={false} />
        ) : (
          <p className="photo-zoom-note">Making {qualityLabel(looking)}…</p>
        )}
      </div>
      <p className="field-hint photo-zoom-hint">Zoomed in to real size. Drag to look around.</p>

      <div className="photo-qualities" role="radiogroup" aria-label="Quality">
        {PHOTO_QUALITIES.map((q) => {
          const v = photo.versions[q.id];
          const edge = q.longEdge ? `${q.longEdge} px` : v ? `${Math.max(v.width, v.height)} px` : 'As taken';
          return (
            <button key={q.id} type="button" role="radio" aria-checked={looking === q.id} className={looking === q.id ? 'photo-quality photo-quality-on' : 'photo-quality'} onClick={() => setLooking(q.id)}>
              <span>{q.label}</span>
              <small>{v ? `${edge} · ${formatBytes(v.blob.size)}` : edge}</small>
            </button>
          );
        })}
      </div>
      <p className="field-hint">{HINTS[looking]}</p>
      <button type="button" className="btn btn-primary" onClick={() => onUse(looking)}>
        Use {qualityLabel(looking)}
      </button>
    </Sheet>
  );
}

interface PickerProps {
  /** What a new photo belongs to: saved straight away. Or give onReady to have them handed back instead. */
  target?: PhotoTarget;
  onReady?: (ready: ReadyPhoto[]) => void | Promise<void>;
  /** One photo only, such as a cover. */
  single?: boolean;
  verb?: string;
  className?: string;
  label?: string;
  children: ReactNode;
}

/** A button that picks photos (on a phone: take one, or choose) and opens the sheet for them. */
export function AddPhotoButton({ target, onReady, single = false, verb, className = 'btn', label, children }: PickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[] | null>(null);
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={!single}
        className="visually-hidden"
        tabIndex={-1}
        aria-label={single ? 'Photo' : 'Photos'}
        onChange={(e) => {
          const list: File[] = Array.from(e.target.files ?? []) as File[];
          e.target.value = '';
          if (list.length) setFiles(single ? list.slice(0, 1) : list);
        }}
      />
      {files && (
        <PhotoSheet
          files={files}
          verb={verb}
          onClose={() => setFiles(null)}
          onReady={async (ready) => {
            if (onReady) await onReady(ready);
            else {
              const saved = await savePhotos(ready, target ?? {});
              toast(saved.length === 1 ? 'Photo added' : `${plural(saved.length, 'photo')} added`);
            }
          }}
        />
      )}
    </>
  );
}
