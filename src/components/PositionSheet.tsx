// Positioning a photo in a label: drag it, and pinch or slide to zoom, to choose what shows in a
// recipe's round label or a bottle's label (and their tiles in lists). Only the position is kept:
// the photo itself stays whole, for full screen.

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { photos as photoStore } from '../db/store.ts';
import { MAX_FRAME_ZOOM, type Photo, type PhotoFrame } from '../db/types.ts';
import { framePlacement, moveFrame } from '../lib/photoLinks.ts';
import { useFullPhotoUrl } from './PhotoImg.tsx';
import { Sheet, toast } from './ui.tsx';

/** The shapes a photo is positioned in, at the size they're edited. */
const SHAPES = {
  round: { w: 240, h: 240, label: 'round label' },
  label: { w: 208, h: 240, label: "bottle's label" },
} as const;

interface Props {
  photo: Photo;
  shape: keyof typeof SHAPES | { w: number; h: number; label: string };
  /** Where it starts, when not the photo's own position. */
  initial?: PhotoFrame | null;
  /** How much of the bottom something covers, such as a name band (a fraction of the height): shaded. */
  covered?: number;
  /** Takes the position instead of saving it with the photo. */
  onDone?: (frame: PhotoFrame) => void;
  onClose: () => void;
}

export function PositionSheet({ photo, shape, initial, covered, onDone, onClose }: Props) {
  const box = typeof shape === 'string' ? SHAPES[shape] : shape;
  const url = useFullPhotoUrl(photo);
  const [frame, setFrame] = useState<PhotoFrame>(() => moveFrame(initial !== undefined ? initial : photo.frame, box.w, box.h, photo.width, photo.height, 0, 0));
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const at = framePlacement(box.w, box.h, photo.width, photo.height, frame);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const down = (e: ReactPointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) pinch.current = { distance: spread(), zoom: frame.zoom };
  };
  const move = (e: ReactPointerEvent) => {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const zoom = pinch.current.zoom * (spread() / pinch.current.distance);
      setFrame((f) => moveFrame(f, box.w, box.h, photo.width, photo.height, 0, 0, zoom));
    } else if (pointers.current.size === 1) {
      setFrame((f) => moveFrame(f, box.w, box.h, photo.width, photo.height, e.clientX - last.x, e.clientY - last.y));
    }
  };
  const up = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  return (
    <Sheet title="Position" onClose={onClose}>
      <p className="muted">Drag the photo, and pinch or use the slider to zoom, to choose what shows in the {box.label}.</p>
      <div className="position-stage">
        <div
          className={`position-shape position-${typeof shape === 'string' ? shape : 'card'}`}
          style={{ width: box.w, height: box.h }}
          role="group"
          aria-label={`The photo in the ${box.label}. Arrow keys move it.`}
          tabIndex={0}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onWheel={(e: { deltaY: number }) => setFrame((f) => moveFrame(f, box.w, box.h, photo.width, photo.height, 0, 0, f.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))}
          onKeyDown={(e) => {
            const moves: Record<string, [number, number]> = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] };
            const by = moves[e.key as string];
            if (!by) return;
            e.preventDefault();
            setFrame((f) => moveFrame(f, box.w, box.h, photo.width, photo.height, by[0], by[1]));
          }}
        >
          {url && <img src={url} alt="" draggable={false} style={{ left: at.x, top: at.y, width: at.w, height: at.h }} />}
          {!!covered && <span className="position-covered" style={{ height: `${covered * 100}%` }} />}
        </div>
      </div>
      <label className="position-zoom">
        <span>Zoom</span>
        <input name="zoom"
          type="range"
          min={1}
          max={MAX_FRAME_ZOOM}
          step={0.05}
          value={frame.zoom}
          onChange={(e) => setFrame((f) => moveFrame(f, box.w, box.h, photo.width, photo.height, 0, 0, Number(e.target.value)))}
        />
      </label>
      <div className="button-row">
        <button type="button" className="btn" onClick={() => setFrame({ x: 0.5, y: 0.5, zoom: 1 })}>
          Reset
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            if (onDone) {
              onDone(frame);
              onClose();
              return;
            }
            await photoStore.save({ ...photo, frame });
            toast('Position saved');
            onClose();
          }}
        >
          {onDone ? 'Done' : 'Save position'}
        </button>
      </div>
    </Sheet>
  );
}
