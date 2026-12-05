// Cropping a photo before it's added: drag the box, or its corners and edges, and pick a shape to
// keep it to. The crop is made from the photo as picked, before it's shrunk, so a close crop keeps
// more detail.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { WHOLE, adjustCrop, CROP_SHAPES, cropForRatio, fitInBox, shapeRatio, type Crop, type CropHandle, type CropShape } from '../lib/photos.ts';
import { Segmented, Sheet } from './ui.tsx';

interface Props {
  url: string;
  dims: { w: number; h: number };
  crop: Crop | null;
  shape: CropShape;
  onClose: () => void;
  onDone: (crop: Crop | null, shape: CropShape) => void;
}

const CORNERS: CropHandle[] = ['nw', 'ne', 'sw', 'se'];
const EDGES: CropHandle[] = ['n', 's', 'e', 'w'];

export function CropSheet({ url, dims, crop: initial, shape: initialShape, onClose, onDone }: Props) {
  const [crop, setCrop] = useState<Crop>(initial ?? WHOLE);
  const [shape, setShape] = useState<CropShape>(initialShape);
  const stage = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drag = useRef<{ handle: CropHandle; x: number; y: number; start: Crop } | null>(null);
  const ratio = shapeRatio(shape, dims.w, dims.h);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The photo, fitted whole in the stage, and the crop on it.
  const fit = box.w ? fitInBox(dims.w, dims.h, box.w, box.h) : null;
  const left = fit ? (box.w - fit.w) / 2 : 0;
  const top = fit ? (box.h - fit.h) / 2 : 0;
  const toPhoto = fit ? dims.w / fit.w : 1;

  const start = (handle: CropHandle) => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, start: crop };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setCrop(adjustCrop(d.start, d.handle, (e.clientX - d.x) * toPhoto, (e.clientY - d.y) * toPhoto, dims.w, dims.h, ratio));
  };
  const end = () => (drag.current = null);

  const pickShape = (next: CropShape) => {
    setShape(next);
    setCrop(cropForRatio(shapeRatio(next, dims.w, dims.h), dims.w, dims.h));
  };

  return (
    <Sheet title="Crop" onClose={onClose}>
      <Segmented label="Shape" value={shape} onChange={pickShape} options={CROP_SHAPES} />
      <div className="crop-stage" ref={stage} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {fit && (
          <>
            <img src={url} alt="The photo to crop" draggable={false} style={{ left, top, width: fit.w, height: fit.h }} />
            <div
              className="crop-box"
              role="group"
              aria-label={`Crop area, ${Math.round(crop.w * dims.w)} × ${Math.round(crop.h * dims.h)} pixels. Arrow keys move it.`}
              tabIndex={0}
              style={{ left: left + crop.x * fit.w, top: top + crop.y * fit.h, width: crop.w * fit.w, height: crop.h * fit.h }}
              onPointerDown={start('move')}
              onKeyDown={(e) => {
                const step = (e.shiftKey ? 0.1 : 0.02) * Math.min(dims.w, dims.h);
                const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                const by = moves[e.key as string];
                if (!by) return;
                e.preventDefault();
                setCrop((c) => adjustCrop(c, 'move', by[0], by[1], dims.w, dims.h, ratio));
              }}
            >
              <span className="crop-thirds" aria-hidden="true" />
              {[...CORNERS, ...(ratio ? [] : EDGES)].map((h) => (
                <span key={h} className={`crop-handle crop-handle-${h}`} aria-hidden="true" onPointerDown={start(h)} />
              ))}
            </div>
          </>
        )}
      </div>
      <p className="field-hint">
        Drag the box to move it, or its {ratio ? 'corners' : 'corners and edges'} to resize it. {Math.round(crop.w * dims.w)} × {Math.round(crop.h * dims.h)} px.
      </p>
      <div className="button-row">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setShape('original');
            setCrop(WHOLE);
          }}
        >
          Reset
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onDone(crop, shape)}>
          Use crop
        </button>
      </div>
    </Sheet>
  );
}
