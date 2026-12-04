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

function draw(img: HTMLImageElement, longEdge: number | null, jpegQuality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, longEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error("This browser can't resize photos."));
  // A PNG with see-through parts gets a white background, as JPEGs have none.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve({ blob, width, height }) : reject(new Error("The photo couldn't be saved."))), 'image/jpeg', jpegQuality),
  );
}

/** A photo at a quality: the JPEG to keep, its size, and a thumbnail. */
export async function shrinkPhoto(source: Blob | HTMLImageElement, quality: PhotoQuality) {
  const img = source instanceof HTMLImageElement ? source : await loadImage(source);
  const main = await draw(img, longEdgeOf(quality), JPEG_QUALITY);
  const thumb = await draw(img, THUMB_EDGE, THUMB_QUALITY);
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
