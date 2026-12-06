// Shrinking photos before they're saved. A phone photo is 3 to 5 MB; drawn again at 1600 px and
// saved as a JPEG it's about a twentieth of that. Drawing it again also leaves behind what the
// camera hid in the file, such as where it was taken, and turns a sideways photo the right way up.
// JPEG, not WebP: Safari can't save WebP from a canvas, and quietly saves a much bigger PNG instead.

import { PHOTO_QUALITIES, type PhotoQuality } from '../db/types.ts';

/** JPEG quality for photos, and for the small copies in lists. */
const JPEG_QUALITY = 0.85;
const THUMB_QUALITY = 0.75;
/** The long edge of a thumbnail. */
export const THUMB_EDGE = 400;
/** Phones refuse to draw much more than this many pixels at once, so Full stops here. */
export const MAX_PIXELS = 16_000_000;

/** The size a photo is drawn at: its long edge no more than longEdge (none: as taken), and no more than MAX_PIXELS. */
export function fitSize(width: number, height: number, longEdge: number | null): { width: number; height: number } {
  const scale = longEdge ? Math.min(1, longEdge / Math.max(width, height)) : 1;
  if (width * height * scale * scale > MAX_PIXELS) {
    const fit = Math.sqrt(MAX_PIXELS / (width * height));
    return { width: Math.max(1, Math.floor(width * fit)), height: Math.max(1, Math.floor(height * fit)) };
  }
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Part of a photo to keep, as fractions of its width and height (0 to 1). The whole photo is { x: 0, y: 0, w: 1, h: 1 }. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 };
export const isWhole = (c: Crop | null | undefined) => !c || (c.x <= 0 && c.y <= 0 && c.w >= 1 && c.h >= 1);

/** Shapes to crop to: width over height, or null for any. Original is the photo's own. */
export type CropShape = 'original' | 'square' | '4:3' | '3:4' | 'free';
export const CROP_SHAPES: { id: CropShape; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'square', label: 'Square' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
  { id: 'free', label: 'Free' },
];
export function shapeRatio(shape: CropShape, width: number, height: number): number | null {
  if (shape === 'free') return null;
  if (shape === 'square') return 1;
  if (shape === '4:3') return 4 / 3;
  if (shape === '3:4') return 3 / 4;
  return width / height;
}

/** The biggest crop of a shape (width over height, in pixels) in the middle of the photo. */
export function cropForRatio(ratio: number | null, width: number, height: number): Crop {
  if (!ratio) return { ...WHOLE };
  const photoRatio = width / height;
  if (ratio >= photoRatio) {
    const h = photoRatio / ratio;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = ratio / photoRatio;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/** What's being dragged: the box, or one of its edges or corners. */
export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * A crop after dragging a handle by dx, dy (in the photo's pixels). With a ratio, a corner keeps the
 * shape, the opposite corner staying put. The crop stays inside the photo and at least `min` of its
 * shorter side across.
 */
export function adjustCrop(c: Crop, handle: CropHandle, dx: number, dy: number, width: number, height: number, ratio: number | null, min = 0.1): Crop {
  let left = c.x * width;
  let top = c.y * height;
  let right = left + c.w * width;
  let bottom = top + c.h * height;
  const minPx = min * Math.min(width, height);
  if (handle === 'move') {
    const w = right - left;
    const h = bottom - top;
    left = clamp(left + dx, 0, width - w);
    top = clamp(top + dy, 0, height - h);
    right = left + w;
    bottom = top + h;
  } else if (ratio && handle.length === 2) {
    // A corner, keeping the shape: the opposite corner stays where it is.
    const east = handle.includes('e');
    const south = handle.includes('s');
    const anchorX = east ? left : right;
    const anchorY = south ? top : bottom;
    const w0 = right - left;
    const grow = Math.abs(dx) >= Math.abs(dy * ratio) ? (east ? dx : -dx) : (south ? dy : -dy) * ratio;
    const roomX = east ? width - anchorX : anchorX;
    const roomY = south ? height - anchorY : anchorY;
    const minW = Math.max(minPx, minPx * ratio);
    const w = clamp(w0 + grow, Math.min(minW, roomX, roomY * ratio), Math.min(roomX, roomY * ratio));
    const h = w / ratio;
    left = east ? anchorX : anchorX - w;
    right = left + w;
    top = south ? anchorY : anchorY - h;
    bottom = top + h;
  } else {
    if (handle.includes('w')) left = clamp(left + dx, 0, right - minPx);
    if (handle.includes('e')) right = clamp(right + dx, left + minPx, width);
    if (handle.includes('n')) top = clamp(top + dy, 0, bottom - minPx);
    if (handle.includes('s')) bottom = clamp(bottom + dy, top + minPx, height);
  }
  return { x: left / width, y: top / height, w: (right - left) / width, h: (bottom - top) / height };
}

/** The biggest w × h that fits a box, keeping its shape. */
export const fitInBox = (w: number, h: number, boxW: number, boxH: number) => {
  const scale = Math.min(boxW / w, boxH / h);
  return { w: w * scale, h: h * scale };
};

/** A crop in a photo's pixels, whole numbers, inside the photo. */
export function cropPixels(c: Crop, width: number, height: number) {
  const sx = clamp(Math.round(c.x * width), 0, width - 1);
  const sy = clamp(Math.round(c.y * height), 0, height - 1);
  return { sx, sy, sw: clamp(Math.round(c.w * width), 1, width - sx), sh: clamp(Math.round(c.h * height), 1, height - sy) };
}

const longEdgeOf = (quality: PhotoQuality) => PHOTO_QUALITIES.find((q) => q.id === quality)?.longEdge ?? null;

/** A picture, decoded and the right way up. */
export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error("This photo can't be opened in this browser. Try a JPEG or PNG.");
  } finally {
    // Decoded: the image keeps its pixels without the URL.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function draw(img: HTMLImageElement, longEdge: number | null, jpegQuality: number, crop?: Crop | null): Promise<{ blob: Blob; width: number; height: number }> {
  const { sx, sy, sw, sh } = cropPixels(crop ?? WHOLE, img.naturalWidth, img.naturalHeight);
  const { width, height } = fitSize(sw, sh, longEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error("This browser can't resize photos."));
  // A PNG with see-through parts gets a white background, as JPEGs have none.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve({ blob, width, height }) : reject(new Error("The photo couldn't be saved."))), 'image/jpeg', jpegQuality),
  );
}

/** A photo at a quality, cropped if asked: the JPEG to keep, its size, and a thumbnail. */
export async function shrinkPhoto(source: Blob | HTMLImageElement, quality: PhotoQuality, crop?: Crop | null) {
  const img = source instanceof HTMLImageElement ? source : await loadImage(source);
  const main = await draw(img, longEdgeOf(quality), JPEG_QUALITY, crop);
  const thumb = await draw(img, THUMB_EDGE, THUMB_QUALITY, crop);
  return { ...main, thumb: thumb.blob };
}

/** A thumbnail of a saved photo. */
export async function thumbnailOf(blob: Blob): Promise<Blob> {
  return (await draw(await loadImage(blob), THUMB_EDGE, THUMB_QUALITY)).blob;
}

/** Asks the browser to keep BrewHive's data even when space runs low (iPhones clear sites that aren't used for weeks). */
export async function keepStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Not offered: nothing to do.
  }
}

/** A size in bytes, for people: 240 KB, 2.1 MB, 62 MB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
