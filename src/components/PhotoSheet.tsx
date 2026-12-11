// Adding photos: pick one or more (on a phone, take one or choose from the library), see each one
// whole, crop it if you like, compare the qualities zoomed in to real pixels (where Standard,
// Sharp and Full actually differ), and add.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { photos as photoStore, saveSettings, useSettings } from '../db/store.ts';
import { PHOTO_QUALITIES, type Photo, type PhotoQuality } from '../db/types.ts';
import { nowLocal, plural } from '../lib/format.ts';
import { WHOLE, fitInBox, fitSize, formatBytes, isWhole, keepStorage, loadImage, shrinkPhoto, type Crop, type CropShape } from '../lib/photos.ts';
import { CropSheet } from './CropSheet.tsx';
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

/** Whether saving failed because the device is out of space for BrewHive. */
export function isOutOfSpace(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { name, code, message } = error as { name?: string; code?: number; message?: string };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || /quota/i.test(message ?? '');
}

/** Out of space part-way through: how many photos were saved before it ran out. */
export class PhotoSpaceError extends Error {
  saved: Photo[];
  constructor(saved: Photo[], total: number) {
    super(
      (saved.length ? `Added ${saved.length} of ${total} photos. ` : '') +
        `There isn't enough space on this device for ${saved.length ? 'the rest' : total === 1 ? 'this photo' : 'these photos'}. Delete some photos, or save a backup and free up space, then try again.`,
    );
    this.saved = saved;
  }
}

/** Saves photos made ready in the sheet, for what they belong to. Returns the saved records. */
export async function savePhotos(ready: ReadyPhoto[], target: PhotoTarget): Promise<Photo[]> {
  const saved: Photo[] = [];
  for (const p of ready) {
    try {
      await savePhoto(p);
    } catch (error) {
      if (isOutOfSpace(error)) throw new PhotoSpaceError(saved, ready.length);
      throw error;
    }
  }
  // The first photo: ask the browser to keep BrewHive's data when space runs low.
  void keepStorage();
  return saved;

  async function savePhoto(p: ReadyPhoto) {
    saved.push(
      await photoStore.add(
        {
          batchId: target.batchId ?? null,
          eventId: target.eventId ?? null,
          cellarId: target.cellarId ?? null,
          recipeId: target.recipeId ?? null,
          width: p.width,
          height: p.height,
          quality: p.quality,
          caption: '',
          takenAt: nowLocal(),
        },
        p.blob,
        p.thumb,
      ),
    );
  }
}

const HINTS: Record<PhotoQuality, string> = {
  standard: 'Good for most photos. Fine print may blur up close.',
  sharp: 'Reads small label print and hydrometer lines.',
  full: 'Every pixel as taken. Uses several times the space.',
};

const qualityLabel = (q: PhotoQuality) => PHOTO_QUALITIES.find((x) => x.id === q)?.label ?? 'Standard';

type Version = ReadyPhoto & { url: string };
export interface Picked {
  file: File;
  img?: HTMLImageElement;
  /** The photo's size as picked, the right way up. */
  dims?: { w: number; h: number };
  /** The part to keep, and the shape it was cropped to. */
  crop: Crop | null;
  shape: CropShape;
  /** Goes up with each new crop, so versions of an older crop are let go. */
  gen: number;
  versions: Partial<Record<PhotoQuality, Version>>;
  error?: string;
  /** Added already (when space ran out part-way through): left out of the next try. */
  done?: boolean;
}

/** An element's size on screen, kept up to date. */
function useBoxSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, size] as const;
}

/** A photo as picked, cropped, fitted whole into its box. */
function CroppedView({ url, dims, crop, alt }: { url: string; dims: { w: number; h: number }; crop: Crop | null; alt: string }) {
  const [box, size] = useBoxSize<HTMLDivElement>();
  const c = crop ?? WHOLE;
  const shown = size.w ? fitInBox(dims.w * c.w, dims.h * c.h, size.w, size.h) : null;
  return (
    <div className="photo-whole" ref={box}>
      {shown && (
        <div className="photo-crop-window" style={{ width: shown.w, height: shown.h }}>
          <img
            src={url}
            alt={alt}
            draggable={false}
            style={{ width: shown.w / c.w, height: shown.h / c.h, left: (-c.x * shown.w) / c.w, top: (-c.y * shown.h) / c.h }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The photos picked and their versions, each made only when it's wanted and only once: the chosen
 * quality as a photo is shown, the others when they're compared or added. A new crop starts over.
 */
function usePicked(files: File[]) {
  const [picked, setPicked] = useState<Picked[]>(() => files.map((file) => ({ file, crop: null, shape: 'original', gen: 0, versions: {} })));
  const live = useRef(picked);
  live.current = picked;
  const making = useRef(new Map<string, Promise<Version | null>>());
  const urls = useRef<string[]>([]);
  // How long making a photo takes on this device, per megapixel, from the last one made.
  const msPerMegapixel = useRef<number | null>(null);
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
  const setDims = (i: number, w: number, h: number) => {
    if (w && h && !live.current[i].dims) update(i, (x) => ({ ...x, dims: { w, h } }));
  };
  const setCrop = (i: number, crop: Crop | null, shape: CropShape) =>
    update(i, (x) => ({ ...x, crop: isWhole(crop) ? null : crop, shape, gen: x.gen + 1, versions: {} }));

  const make = (i: number, q: PhotoQuality): Promise<Version | null> => {
    const { gen, crop } = live.current[i];
    const have = live.current[i].versions[q];
    if (have) return Promise.resolve(have);
    const key = `${i}:${q}:${gen}`;
    const pending = making.current.get(key);
    if (pending) return pending;
    const job = (async () => {
      try {
        const began = performance.now();
        const img = live.current[i].img ?? (await loadImage(live.current[i].file));
        const made = await shrinkPhoto(img, q, crop);
        msPerMegapixel.current = (performance.now() - began) / Math.max(0.05, (made.width * made.height) / 1e6);
        const url = URL.createObjectURL(made.blob);
        urls.current.push(url);
        const version = { ...made, quality: q, url };
        update(i, (x) => ({
          ...x,
          img,
          dims: x.dims ?? { w: img.naturalWidth, h: img.naturalHeight },
          versions: x.gen === gen ? { ...x.versions, [q]: version } : x.versions,
        }));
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
  /** About how long a quality will take to make, in ms: from how long the last one took for its size. */
  const estimate = (i: number, q: PhotoQuality): number => {
    const p = live.current[i];
    const c = p.crop ?? WHOLE;
    const edge = PHOTO_QUALITIES.find((x) => x.id === q)?.longEdge ?? null;
    const px = p.dims ? fitSize(p.dims.w * c.w, p.dims.h * c.h, edge) : { width: 2000, height: 1500 };
    const mp = (px.width * px.height) / 1e6;
    // Before anything is made: a cautious guess for a phone.
    return Math.max(400, mp * (msPerMegapixel.current ?? 350));
  };
  const markDone = (indexes: number[]) => setPicked((all) => all.map((x, n) => (indexes.includes(n) ? { ...x, done: true } : x)));
  return { picked, previews, make, setDims, setCrop, estimate, markDone };
}

/**
 * Something being made: a spinning circle, and a bar that fills over about as long as it should take
 * (it slows near the end, and finishes when it's ready). Both are drawn by the browser on its own,
 * so they keep moving while the photo is worked on.
 */
export function Making({ label, ms, className = '' }: { label: string; ms: number; className?: string }) {
  return (
    <span className={`making ${className}`} role="status">
      <span className="making-text">
        <span className="making-spin" aria-hidden="true" />
        {label}
      </span>
      <span className="making-bar" aria-hidden="true">
        {/* Runs a little past the estimate, slowing as it goes, so a slow photo doesn't sit at full. */}
        <span style={{ animationDuration: `${Math.round(ms * 1.6)}ms` }} />
      </span>
    </span>
  );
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

/** The sheet itself, for photos already picked: the whole photo, its quality, Crop and Compare qualities. */
export function PhotoSheet({ files, onReady, onClose, verb = 'Add' }: Props) {
  const settings = useSettings();
  const start = settings.photoQuality ?? 'standard';
  const { picked, previews, make, setDims, setCrop, estimate, markDone } = usePicked(files);
  const [adding, setAdding] = useState<{ n: number; total: number; ms: number } | null>(null);
  const [current, setCurrent] = useState(0);
  const [qualities, setQualities] = useState<PhotoQuality[]>(() => files.map(() => start));
  const [forAll, setForAll] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [cropping, setCropping] = useState(false);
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
  }, [current, quality, shown.gen]);

  const choose = (q: PhotoQuality) => {
    setTouched(true);
    setQualities((all) => all.map((old, n) => (forAll || n === current ? q : old)));
  };
  const usable = picked.filter((p) => !p.error && !p.done).length;

  const add = async () => {
    setSaving(true);
    const sent: number[] = [];
    try {
      const ready: ReadyPhoto[] = [];
      const todo = picked.map((p, n) => ({ p, n })).filter(({ p }) => !p.error && !p.done);
      for (const [k, { p, n }] of todo.entries()) {
        // Making each one can take a moment: say which, with its own progress.
        setAdding({ n: k + 1, total: todo.length, ms: p.versions[qualities[n]] ? 300 : estimate(n, qualities[n]) });
        const made = await make(n, qualities[n]);
        if (!made) continue;
        ready.push({ blob: made.blob, thumb: made.thumb, width: made.width, height: made.height, quality: made.quality });
        sent.push(n);
      }
      // The quality chosen last is where new photos start.
      if (qualities[current] !== start) await saveSettings({ photoQuality: qualities[current] });
      await onReady(ready);
      onClose();
    } catch (error) {
      if (error instanceof PhotoSpaceError && error.saved.length) {
        // Those saved before space ran out stay added; the rest stay here to try again.
        const doneNow = sent.slice(0, error.saved.length);
        markDone(doneNow);
        const left = picked.findIndex((p, n) => !p.error && !p.done && !doneNow.includes(n));
        if (left >= 0) setCurrent(left);
      }
      toast(error instanceof Error ? error.message : "The photos couldn't be added.");
      setSaving(false);
      setAdding(null);
    }
  };

  const size = sizeOf(shown.versions[quality]);
  const url = previews[current];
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
              {p.done && (
                <span className="photo-pick-done" aria-label="added">
                  <Icon name="check" size={14} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {shown.error ? (
        <div className="photo-whole">
          <p className="photo-zoom-note" role="alert">
            {shown.error}
          </p>
        </div>
      ) : url && shown.dims ? (
        <CroppedView url={url} dims={shown.dims} crop={shown.crop} alt={`Photo ${current + 1}${shown.crop ? ', cropped' : ''}`} />
      ) : (
        <div className="photo-whole">
          {/* Read the photo's size as it loads; it shows fitted, then cropped, once known. */}
          {url && <img src={url} alt="" className="photo-measure" onLoad={(e: { currentTarget: HTMLImageElement }) => setDims(current, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} />}
        </div>
      )}

      {!shown.error && (
        <div className="photo-quality-line">
          {size ? (
            <span>
              <strong>{qualityLabel(quality)}</strong>
              <span className="muted"> · {size}</span>
            </span>
          ) : (
            <Making key={`${current}:${quality}:${shown.gen}`} label={`Making ${qualityLabel(quality)}…`} ms={estimate(current, quality)} className="making-inline" />
          )}
          <span className="photo-tools">
            <button type="button" className="btn btn-small" disabled={!shown.dims} onClick={() => setCropping(true)}>
              {shown.crop ? 'Crop ✓' : 'Crop'}
            </button>
            <button type="button" className="btn btn-small" onClick={() => setComparing(true)}>
              Compare
            </button>
          </span>
        </div>
      )}

      {picked.length > 1 && (
        <label className="check-field">
          <input name="for-all"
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

      {adding && adding.total > 1 && <Making key={adding.n} label={`Adding ${adding.n} of ${adding.total}…`} ms={adding.ms} className="making-inline making-adding" />}
      <button type="button" className="btn btn-primary" disabled={saving || usable === 0} onClick={add}>
        {saving ? 'Adding…' : usable <= 1 ? `${verb} photo` : `${verb} ${plural(usable, 'photo')}`}
      </button>

      {comparing && (
        <CompareSheet
          photo={shown}
          index={current}
          make={make}
          estimate={estimate}
          quality={quality}
          onClose={() => setComparing(false)}
          onUse={(q) => {
            choose(q);
            setComparing(false);
          }}
        />
      )}
      {cropping && url && shown.dims && (
        <CropSheet
          url={url}
          dims={shown.dims}
          crop={shown.crop}
          shape={shown.shape}
          onClose={() => setCropping(false)}
          onDone={(crop, shape) => {
            setCrop(current, crop, shape);
            setCropping(false);
          }}
        />
      )}
    </Sheet>
  );
}

/**
 * Comparing qualities: the photo zoomed in to real size, where they differ. Every quality is drawn
 * at the size Full would be (one image pixel to a screen pixel), so switching compares the same
 * spot. Each quality is made when it's tapped, one at a time; until it's ready, the one before
 * stays, so the spot you're looking at stays put.
 */
function CompareSheet({ photo, index, make, estimate, quality, onClose, onUse }: {
  photo: Picked;
  index: number;
  make: (i: number, q: PhotoQuality) => Promise<Version | null>;
  estimate: (i: number, q: PhotoQuality) => number;
  quality: PhotoQuality;
  onClose: () => void;
  onUse: (q: PhotoQuality) => void;
}) {
  const [looking, setLooking] = useState<PhotoQuality>(quality);
  // The last quality shown stays until the next is ready, so the spot you're looking at stays put.
  const [lastShown, setLastShown] = useState<Version | undefined>(photo.versions[quality]);
  const zoom = useRef<HTMLDivElement>(null);
  const centered = useRef(false);
  useEffect(() => {
    void make(index, looking);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looking]);
  const ready = photo.versions[looking];
  useEffect(() => {
    if (ready) setLastShown(ready);
  }, [ready]);
  // One already made shows at once, with nothing about making it.
  const displayed = ready ?? lastShown;

  const c = photo.crop ?? WHOLE;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const displayWidth = photo.dims ? Math.round(fitSize(photo.dims.w * c.w, photo.dims.h * c.h, null).width / dpr) : undefined;

  // Start in the middle of the photo, once it's drawn at that size.
  useEffect(() => {
    const box = zoom.current;
    if (!box || !displayWidth || !displayed || centered.current) return;
    const center = () => {
      centered.current = true;
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
      box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
    };
    const image = box.querySelector('img');
    if (image && !image.complete) image.addEventListener('load', center, { once: true });
    else center();
  }, [displayWidth, displayed]);

  return (
    <Sheet title="Compare qualities" onClose={onClose}>
      <div className="photo-zoom-wrap">
        <div className="photo-zoom" ref={zoom}>
          {photo.error ? (
            <p className="photo-zoom-note" role="alert">
              {photo.error}
            </p>
          ) : displayed && displayWidth ? (
            <img src={displayed.url} alt={`${qualityLabel(displayed.quality)}, zoomed in`} style={{ width: displayWidth, maxWidth: 'none' }} draggable={false} />
          ) : (
            <span className="photo-zoom-note">
              <Making key={looking} label={`Making ${qualityLabel(looking)}…`} ms={estimate(index, looking)} className="making-dark" />
            </span>
          )}
        </div>
        {!ready && displayed && <Making key={looking} label={`Making ${qualityLabel(looking)}…`} ms={estimate(index, looking)} className="photo-zoom-making" />}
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
/**
 * Phones and tablets: a choice of taking a photo or choosing some, since Android's photo picker
 * doesn't offer the camera when several photos may be picked. An iPhone or iPad asks that itself
 * (Photo Library, Take Photo, Choose File), so it goes straight there, as a computer goes straight
 * to its files.
 */
const isApple = () =>
  typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const offersCamera = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches && !isApple();

export function AddPhotoButton({ target, onReady, single = false, verb, className = 'btn', label, children }: PickerProps) {
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const picked = (list: File[]) => {
    if (list.length) setFiles(single ? list.slice(0, 1) : list);
  };
  const read = (e: { target: HTMLInputElement }) => {
    const list: File[] = Array.from(e.target.files ?? []) as File[];
    e.target.value = '';
    picked(list);
  };
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => (offersCamera() ? setChoosing(true) : library.current?.click())}>
        {children}
      </button>
      <input name="photos" ref={library} type="file" accept="image/*" multiple={!single} className="visually-hidden" tabIndex={-1} aria-label={single ? 'Photo' : 'Photos'} onChange={read} />
      <input name="camera" ref={camera} type="file" accept="image/*" capture="environment" className="visually-hidden" tabIndex={-1} aria-label="Take a photo" onChange={read} />
      {choosing && (
        <Sheet title={single ? 'Take or choose a photo' : 'Take or choose photos'} onClose={() => setChoosing(false)}>
          <div className="photo-source">
            <button
              type="button"
              className="btn photo-source-btn"
              onClick={() => {
                setChoosing(false);
                camera.current?.click();
              }}
            >
              <Icon name="camera" size={26} />
              Take photo
            </button>
            <button
              type="button"
              className="btn photo-source-btn"
              onClick={() => {
                setChoosing(false);
                library.current?.click();
              }}
            >
              <Icon name="photos" size={26} />
              {single ? 'Choose a photo' : 'Choose photos'}
            </button>
          </div>
        </Sheet>
      )}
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
