// Adding photos: pick one or more (on a phone, take one or choose from the library), see the
// chosen quality zoomed in to real pixels, where Standard, Sharp and Full actually differ, and add.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { photos as photoStore, saveSettings, useSettings } from '../db/store.ts';
import { PHOTO_QUALITIES, type Photo, type PhotoQuality } from '../db/types.ts';
import { nowLocal, plural } from '../lib/format.ts';
import { formatBytes, keepStorage, loadImage, shrinkPhoto } from '../lib/photos.ts';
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

type Version = ReadyPhoto & { url: string };
interface Picked {
  file: File;
  img?: HTMLImageElement;
  versions: Partial<Record<PhotoQuality, Version>>;
  error?: string;
}

interface Props {
  files: File[];
  /** Called with the photos made ready; the sheet closes after. */
  onReady: (ready: ReadyPhoto[]) => void | Promise<void>;
  onClose: () => void;
  /** The add button's word: "Add" (the default) or "Use" for a single photo, such as a cover. */
  verb?: string;
}

/** The sheet itself, for photos already picked. */
export function PhotoSheet({ files, onReady, onClose, verb = 'Add' }: Props) {
  const settings = useSettings();
  const start = settings.photoQuality ?? 'standard';
  const [picked, setPicked] = useState<Picked[]>(() => files.map((file) => ({ file, versions: {} })));
  const [current, setCurrent] = useState(0);
  const [qualities, setQualities] = useState<PhotoQuality[]>(() => files.map(() => start));
  const [forAll, setForAll] = useState(true);
  // Settings may load a moment after the sheet opens: start from them until a quality is picked.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) setQualities((all) => all.map(() => start));
  }, [start, touched]);
  const [saving, setSaving] = useState(false);
  const zoom = useRef<HTMLDivElement>(null);
  const centered = useRef(-1);
  const urls = useRef<string[]>([]);

  // Let go of the preview images when the sheet closes.
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // Make the three versions of the photo on show, Standard first.
  useEffect(() => {
    let active = true;
    const i = current;
    (async () => {
      const p = picked[i];
      if (p.error || PHOTO_QUALITIES.every((q) => p.versions[q.id])) return;
      try {
        const img = p.img ?? (await loadImage(p.file));
        for (const q of PHOTO_QUALITIES) {
          if (!active) return;
          if (picked[i].versions[q.id]) continue;
          const made = await shrinkPhoto(img, q.id);
          const url = URL.createObjectURL(made.blob);
          urls.current.push(url);
          setPicked((all) => all.map((x, n) => (n === i ? { ...x, img, versions: { ...x.versions, [q.id]: { ...made, quality: q.id, url } } } : x)));
        }
      } catch (error) {
        setPicked((all) => all.map((x, n) => (n === i ? { ...x, error: error instanceof Error ? error.message : "This photo can't be opened." } : x)));
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const shown = picked[current];
  const quality = qualities[current];
  const version = shown.versions[quality];
  const full = shown.versions.full;
  // Every version drawn at the size Full is, one image pixel to a screen pixel: where they differ.
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const displayWidth = full ? Math.round(full.width / dpr) : undefined;

  // Start in the middle of the photo, once it's drawn at that size.
  useEffect(() => {
    const box = zoom.current;
    if (!box || !displayWidth || centered.current === current) return;
    centered.current = current;
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
  }, [displayWidth, current]);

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
        const q = qualities[n];
        const made = p.versions[q] ?? { ...(await shrinkPhoto(p.img ?? p.file, q)), quality: q };
        ready.push({ blob: made.blob, thumb: made.thumb, width: made.width, height: made.height, quality: q });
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
              {p.versions.standard ? <img src={p.versions.standard.url} alt="" /> : <Icon name="camera" size={20} />}
            </button>
          ))}
        </div>
      )}

      <div className="photo-zoom" ref={zoom}>
        {shown.error ? (
          <p className="photo-zoom-note" role="alert">
            {shown.error}
          </p>
        ) : version && displayWidth ? (
          <img src={version.url} alt={`Photo ${current + 1}, ${PHOTO_QUALITIES.find((q) => q.id === quality)?.label}, zoomed in`} style={{ width: displayWidth, maxWidth: 'none' }} draggable={false} />
        ) : (
          <p className="photo-zoom-note">Getting the photo ready…</p>
        )}
      </div>
      {!shown.error && <p className="field-hint photo-zoom-hint">Zoomed in to real size. Drag to look around.</p>}

      <div className="photo-qualities" role="radiogroup" aria-label="Quality">
        {PHOTO_QUALITIES.map((q) => {
          const v = shown.versions[q.id];
          return (
            <button key={q.id} type="button" role="radio" aria-checked={quality === q.id} className={quality === q.id ? 'photo-quality photo-quality-on' : 'photo-quality'} onClick={() => choose(q.id)}>
              <span>{q.label}</span>
              <small>{v ? `${q.id === 'full' ? `${Math.max(v.width, v.height)} px` : `${q.longEdge} px`} · ${formatBytes(v.blob.size)}` : `${q.longEdge ? `${q.longEdge} px` : 'As taken'}`}</small>
            </button>
          );
        })}
      </div>
      <p className="field-hint">{HINTS[quality]}</p>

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
          <span>Use for all {picked.length} photos</span>
        </label>
      )}

      <button type="button" className="btn btn-primary" disabled={saving || usable === 0} onClick={add}>
        {saving ? 'Adding…' : usable <= 1 ? `${verb} photo` : `${verb} ${plural(usable, 'photo')}`}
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
