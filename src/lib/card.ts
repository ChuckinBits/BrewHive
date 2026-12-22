// The share card: a recipe or batch drawn as a picture to post anywhere. 1080 px wide, square or
// tall (4:5, which Instagram and most feeds show whole). Drawn on a canvas from the facts in
// share.ts, with the app's own vessel or book drawing and, if chosen, a photo.

import type { CardShapeId, ShareFacts, ShareOptions } from './share.ts';
import { SITE_LINE, stepsOf } from './share.ts';
import type { PhotoFrame } from '../db/types.ts';
import { framePlacement } from './photoLinks.ts';

/** square 1:1, tall 4:5, pin 2:3, story 9:16 (a tall card in the middle of the screen). */
export type CardShape = CardShapeId;
export type CardTheme = 'light' | 'dark';

export const CARD_WIDTH = 1080;
export const cardHeight = (shape: CardShape) => ({ square: 1080, tall: 1350, pin: 1620, story: 1920 })[shape];

/** The app's honey colors, light and dark (as in styles.css). */
const THEMES = {
  light: { bg: '#FFFCF5', ink: '#2A1F14', muted: '#6B5A45', line: '#EFDDBD', glass: 'rgba(255,255,255,0.72)', accent: '#F2A93B', onAccent: '#2A1F14' },
  dark: { bg: '#17110B', ink: '#F6EBDA', muted: '#B8A68E', line: '#3A2D20', glass: 'rgba(255,255,255,0.10)', accent: '#F2A93B', onAccent: '#2A1F14' },
} as const;
type Palette = (typeof THEMES)[CardTheme];

export interface CardInput {
  facts: ShareFacts;
  options: ShareOptions;
  shape: CardShape;
  theme: CardTheme;
  /** The vessel or book as drawn in the app, to copy onto the card. */
  art: SVGSVGElement | null;
  /** A photo to show in place of the art. */
  photo: Blob | null;
  /** Where the photo sits in its square, moved by hand. */
  frame?: PhotoFrame | null;
  /** Where the rest can be read when it doesn't all fit, as in "in the caption", or '' when nowhere. */
  restIn?: string;
}

const P = 80; // margin

function fonts(): { display: string; body: string } {
  const css = getComputedStyle(document.documentElement);
  return {
    display: css.getPropertyValue('--font-display').trim() || 'system-ui, sans-serif',
    body: css.getPropertyValue('--font-body').trim() || 'system-ui, sans-serif',
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be read.'));
    img.src = src;
  });
}

async function blobImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await loadImage(url);
  } finally {
    // The image is decoded once loaded, so the URL can go.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/**
 * The app's drawing as a standalone picture in the card's colors. On screen it takes its glass and
 * line colors from the stylesheet, which a picture made from it can't see, so they're written in.
 */
export async function artImage(svg: SVGSVGElement, palette: Palette): Promise<HTMLImageElement> {
  // Drawn large, so it stays sharp at the card's size.
  return blobImage(new Blob([artMarkup(svg, palette, svg.viewBox.baseVal.height * 4)], { type: 'image/svg+xml' }));
}

/** The drawing as SVG text for a web page, in the card's colors. */
export const artSvg = (svg: SVGSVGElement, theme: CardTheme, height: number): string => artMarkup(svg, THEMES[theme], height);

function artMarkup(svg: SVGSVGElement, palette: Palette, height: number): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.querySelectorAll('.bubbles').forEach((g) => g.remove());
  for (const el of [copy, ...copy.querySelectorAll('*')]) {
    const cls = el.getAttribute('class') ?? '';
    if (cls.includes('vessel-glass') && !el.getAttribute('fill')) el.setAttribute('fill', palette.glass);
    if (cls.includes('vessel-line') && !el.getAttribute('stroke')) el.setAttribute('stroke', palette.ink);
    if (cls.includes('airlock-bubble')) el.setAttribute('fill', palette.accent);
    el.removeAttribute('class');
  }
  const box = svg.viewBox.baseVal;
  copy.setAttribute('width', String(Math.round((box.width * height) / box.height)));
  copy.setAttribute('height', String(height));
  return new XMLSerializer().serializeToString(copy);
}

/** Splits text into lines that fit a width, at the canvas's current font. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A line of the body: a heading, an item or a paragraph. */
interface Block {
  text: string;
  font: string;
  color: string;
  size: number;
  /** Space above it. */
  gap: number;
  /** A marker drawn in the margin, such as "•" or "2.". */
  marker?: string;
  /** What it is, to say what's left out when the card runs out of room. */
  part?: 'step' | 'other';
}

export interface DrawnCard {
  canvas: HTMLCanvasElement;
  /** How many of the steps are on it, so the caption can carry the rest. */
  stepsShown: number;
}

export async function drawCard(input: CardInput): Promise<DrawnCard> {
  // A story is the tall card, in the middle of a full phone screen.
  if (input.shape === 'story') {
    const { canvas: inner, stepsShown } = await drawCard({ ...input, shape: 'tall' });
    const canvas = document.createElement('canvas');
    canvas.width = CARD_WIDTH;
    canvas.height = cardHeight('story');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser can’t draw the card.');
    ctx.fillStyle = THEMES[input.theme].bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(inner, 0, (canvas.height - inner.height) / 2);
    return { canvas, stepsShown };
  }
  const { facts, options, shape } = input;
  const pal = THEMES[input.theme];
  const { display, body } = fonts();
  await Promise.all([document.fonts.load(`600 60px ${display}`), document.fonts.load(`400 30px ${body}`), document.fonts.load(`600 30px ${body}`)]).catch(() => {});

  const W = CARD_WIDTH;
  const H = cardHeight(shape);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser can’t draw the card.');
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // Header: the photo or the art, with the name and what it is beside it.
  const artH = 240;
  let artW = 0;
  if (input.photo) {
    const img = await blobImage(input.photo).catch(() => null);
    if (img) {
      artW = artH;
      const at = framePlacement(artW, artH, img.width, img.height, input.frame);
      ctx.save();
      roundRect(ctx, P, P, artW, artH, 28);
      ctx.clip();
      ctx.drawImage(img, P + at.x, P + at.y, at.w, at.h);
      ctx.restore();
    }
  }
  if (!artW && input.art) {
    const img = await artImage(input.art, pal).catch(() => null);
    if (img) {
      artW = (artH * img.width) / img.height;
      ctx.drawImage(img, P, P, artW, artH);
    }
  }
  const tx = P + (artW ? artW + 48 : 0);
  const tw = W - P - tx;

  let nameSize = 72;
  let nameLines: string[];
  for (;;) {
    ctx.font = `600 ${nameSize}px ${display}`;
    nameLines = wrap(ctx, facts.name, tw);
    if (nameLines.length <= 2 || nameSize <= 52) break;
    nameSize -= 6;
  }
  nameLines = nameLines.slice(0, 3);
  const subLines: { text: string; font: string; size: number }[] = [];
  ctx.font = `500 34px ${body}`;
  for (const t of wrap(ctx, facts.subtitle, tw)) subLines.push({ text: t, font: `500 34px ${body}`, size: 34 });
  ctx.font = `400 28px ${body}`;
  for (const d of facts.details) for (const t of wrap(ctx, d, tw)) subLines.push({ text: t, font: `400 28px ${body}`, size: 28 });
  // The name and what it is, centred beside the art.
  const nameH = nameSize * 1.1;
  const textH = nameLines.length * nameH + (subLines.length ? 14 : 0) + subLines.reduce((n, l) => n + l.size * 1.4, 0);
  let y = P + Math.max(0, (artH - textH) / 2);
  ctx.fillStyle = pal.ink;
  ctx.font = `600 ${nameSize}px ${display}`;
  for (const l of nameLines) {
    ctx.fillText(l, tx, y + nameSize * 0.85);
    y += nameH;
  }
  if (subLines.length) y += 14;
  ctx.fillStyle = pal.muted;
  for (const l of subLines) {
    ctx.font = l.font;
    ctx.fillText(l.text, tx, y + l.size * 1.05);
    y += l.size * 1.4;
  }
  y = Math.max(P + artH, y) + 40;

  // The numbers, between two rules.
  if (facts.stats.length) {
    const cols = facts.stats.slice(0, 4);
    const colW = (W - 2 * P) / cols.length;
    ctx.fillStyle = pal.line;
    ctx.fillRect(P, y, W - 2 * P, 3);
    cols.forEach((s, i) => {
      const x = P + i * colW;
      ctx.fillStyle = pal.ink;
      let size = 54;
      ctx.font = `600 ${size}px ${display}`;
      while (ctx.measureText(s.value).width > colW - 16 && size > 30) {
        size -= 4;
        ctx.font = `600 ${size}px ${display}`;
      }
      ctx.fillText(s.value, x, y + 74);
      ctx.fillStyle = pal.muted;
      ctx.font = `400 28px ${body}`;
      ctx.fillText(s.label, x, y + 112);
    });
    y += 138;
    ctx.fillStyle = pal.line;
    ctx.fillRect(P, y, W - 2 * P, 3);
    y += 20;
  }

  // The body: ingredients (by stage when some go in later), then the steps if chosen, then notes if
  // chosen. A square card has no room for them one under another, so with steps it uses two columns:
  // ingredients on the left and steps on the right, or, when that doesn't fit, all of it running down
  // the left column and on into the right, like a newspaper. The text takes the size that fits it
  // all; past the smallest, it stops with a line saying how much more there is.
  const footerTop = H - P - 56;
  const limit = footerTop - 28;
  const steps = stepsOf(facts, options);
  const sideBySide = shape === 'square' && steps.length > 0 && facts.ingredients.length > 0;
  const blocksAt = (size: number, part: 'all' | 'ingredients' | 'rest'): Block[] => {
    const out: Block[] = [];
    const heading = (text: string) => out.push({ text, font: `600 ${size + 5}px ${display}`, color: pal.ink, size: size + 5, gap: out.length ? size : 14 });
    const item = (text: string, marker: string) => out.push({ text, font: `400 ${size}px ${body}`, color: pal.ink, size, gap: 4, marker });
    // A stage's name over its ingredients: smaller, in the muted color, so it reads as a part of the list.
    const stage = (text: string) => out.push({ text, font: `600 ${size - 4}px ${body}`, color: pal.muted, size: size - 4, gap: Math.round(size * 0.45) });
    if (part !== 'rest' && facts.ingredients.length) {
      heading('Ingredients');
      if (facts.ingredientStages.length)
        for (const s of facts.ingredientStages) {
          stage(s.label);
          s.items.forEach((t) => item(t, '•'));
        }
      else facts.ingredients.forEach((t) => item(t, '•'));
    }
    if (part === 'ingredients') return out;
    if (steps.length) {
      heading('Steps');
      steps.forEach((t, i) => out.push({ text: t, font: `400 ${size}px ${body}`, color: pal.ink, size, gap: 4, marker: `${i + 1}.`, part: 'step' }));
    }
    if (options.notes && facts.notes) {
      heading('Notes');
      out.push({ text: facts.notes, font: `italic 400 ${size}px ${body}`, color: pal.muted, size, gap: 4 });
    }
    return out;
  };
  const colGap = 48;
  const colW = (W - 2 * P - colGap) / 2;
  const columns = sideBySide ? [{ x: P }, { x: P + colW + colGap }] : [{ x: P }];
  const width = sideBySide ? colW : W - 2 * P;
  const indent = sideBySide ? 36 : 44;
  const layout = (blocks: Block[], width: number) =>
    blocks.map((b) => {
      ctx.font = b.font;
      return { b, lines: wrap(ctx, b.text, width - (b.marker ? indent : 0)) };
    });
  type Laid = ReturnType<typeof layout>;
  const heightOf = (laid: Laid) => laid.reduce((n, { b, lines }) => n + b.gap + lines.length * b.size * 1.38, 0);
  // The largest size that fits every column: a little bigger when there's room, smaller when there isn't.
  const sizes = sideBySide ? [31, 29, 27, 25, 23, 21] : [35, 33, 31, 29, 27, 25];
  const fits = (cols: Laid[]) => cols.every((l) => y + heightOf(l) <= limit);
  /** All of it in order, filling the left column and running on into the right. */
  const flowed = (size: number): Laid[] => {
    const all = layout(blocksAt(size, 'all'), width);
    let h = 0;
    let k = 0;
    for (; k < all.length; k++) {
      const add = all[k].b.gap + all[k].lines.length * all[k].b.size * 1.38;
      if (y + h + add > limit) break;
      h += add;
    }
    // A heading stays with what's under it.
    while (k > 0 && !all[k - 1].b.marker && all[k - 1].b.font.startsWith('600')) k--;
    return [all.slice(0, k), all.slice(k).map((l, i) => (i === 0 ? { ...l, b: { ...l.b, gap: 14 } } : l))];
  };
  const layAll = (size: number): Laid[] => {
    if (!sideBySide) return [layout(blocksAt(size, 'all'), width)];
    const apart = [layout(blocksAt(size, 'ingredients'), width), layout(blocksAt(size, 'rest'), width)];
    return fits(apart) ? apart : flowed(size);
  };
  let laid = layAll(sizes[0]);
  for (const size of sizes.slice(1)) {
    if (fits(laid)) break;
    laid = layAll(size);
  }
  const top = y;
  const restIn = input.restIn ?? 'in the caption';
  let stepsShown = 0;
  columns.forEach((col, n) => {
    const blocks = laid[n];
    let cy = top;
    // Where it ran out of room: the first block not drawn. A list item is drawn whole or not at all,
    // and a heading only with the first line under it.
    let stop = blocks.length;
    for (let k = 0; k < blocks.length; k++) {
      const { b, lines } = blocks[k];
      const lineH = b.size * 1.38;
      const next = blocks[k + 1];
      const need = b.marker
        ? b.gap + lines.length * lineH
        : b.gap + lineH + (next && b.font.startsWith('600') ? next.b.gap + next.b.size * 1.38 : 0);
      if (cy + need > limit) {
        stop = k;
        break;
      }
      cy += b.gap;
      ctx.font = b.font;
      const x = col.x + (b.marker ? indent : 0);
      let i = 0;
      for (; i < lines.length && cy + lineH <= limit; i++) {
        cy += lineH;
        if (i === 0 && b.marker) {
          ctx.fillStyle = pal.muted;
          ctx.fillText(b.marker, col.x, cy - b.size * 0.3);
        }
        ctx.fillStyle = b.color;
        ctx.fillText(lines[i], x, cy - b.size * 0.3);
      }
      // A long paragraph, such as the notes, stops part way.
      if (i < lines.length) {
        stop = k;
        break;
      }
      if (b.part === 'step') stepsShown++;
    }
    if (stop < blocks.length) {
      const left = blocks.slice(stop).filter(({ b }) => b.marker || b.part !== undefined || !b.font.startsWith('600'));
      const steps = left.filter(({ b }) => b.part === 'step').length;
      const more = steps && steps === left.length ? `+ ${steps} more ${steps === 1 ? 'step' : 'steps'}` : restIn ? '+ the rest' : '…';
      const text = restIn ? `${more} ${restIn}` : more;
      ctx.fillStyle = pal.muted;
      ctx.font = `italic 400 26px ${body}`;
      ctx.fillText(text, col.x, Math.min(cy + 40, limit + 20));
    }
  });

  // Footer: BrewHive's icon and name, and the rating if chosen.
  const icon = await loadImage(new URL('favicon.svg', document.baseURI).href).catch(() => null);
  const fy = H - P;
  let fx = P;
  if (icon) {
    ctx.drawImage(icon, P, fy - 52, 52, 52);
    fx += 68;
  }
  ctx.fillStyle = pal.muted;
  ctx.font = `500 29px ${body}`;
  ctx.fillText(SITE_LINE, fx, fy - 15);
  if (options.rating && facts.rating != null) {
    const text = `★ ${String(Number(facts.rating.toFixed(1)))}`;
    ctx.font = `600 34px ${display}`;
    const w = ctx.measureText(text).width + 40;
    ctx.fillStyle = pal.accent;
    roundRect(ctx, W - P - w, fy - 56, w, 56, 14);
    ctx.fill();
    ctx.fillStyle = pal.onAccent;
    ctx.fillText(text, W - P - w + 20, fy - 16);
  }
  return { canvas, stepsShown };
}

/**
 * Just the photo: the person's own picture filling the card, with the name, what it is and the
 * numbers on a band across the bottom. The recipe itself goes in the caption.
 */
/** About how much of a photo card the name band covers, in px: for one line of name and one below it. */
export const PHOTO_BAND = 300;

export async function drawPhotoCard(input: { facts: ShareFacts; options: ShareOptions; shape: CardShape; theme: CardTheme; photo: Blob; frame?: PhotoFrame | null }): Promise<DrawnCard> {
  const { facts, options, shape } = input;
  const pal = THEMES[input.theme];
  const { display, body } = fonts();
  await Promise.all([document.fonts.load(`600 60px ${display}`), document.fonts.load(`400 30px ${body}`)]).catch(() => {});
  const W = CARD_WIDTH;
  const H = cardHeight(shape);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser can’t draw the card.');
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);
  const img = await blobImage(input.photo);
  const at = framePlacement(W, H, img.width, img.height, input.frame);
  ctx.drawImage(img, at.x, at.y, at.w, at.h);

  // The band: the name, what it is with the numbers, and BrewHive.
  const tw = W - 2 * P;
  ctx.font = `600 64px ${display}`;
  const nameLines = wrap(ctx, facts.name, tw).slice(0, 2);
  ctx.font = `500 32px ${body}`;
  // Just the ABV: the rest of the numbers are in the caption.
  const abv = facts.stats.find((st) => st.label.startsWith('ABV'));
  const sub = [facts.subtitle, abv ? `${abv.value} ${abv.label}` : ''].filter(Boolean).join(' · ');
  const subLines = wrap(ctx, sub, tw).slice(0, 2);
  const bandH = 56 + nameLines.length * 72 + subLines.length * 44 + 28 + 52 + 48;
  const top = H - bandH;
  const fade = ctx.createLinearGradient(0, top - 120, 0, top);
  const solid = input.theme === 'dark' ? 'rgba(23,17,11,0.88)' : 'rgba(255,252,245,0.9)';
  fade.addColorStop(0, solid.replace(/0\.\d+\)$/, '0)'));
  fade.addColorStop(1, solid);
  ctx.fillStyle = fade;
  ctx.fillRect(0, top - 120, W, 120);
  ctx.fillStyle = solid;
  ctx.fillRect(0, top, W, bandH);
  let y = top + 56;
  ctx.fillStyle = pal.ink;
  ctx.font = `600 64px ${display}`;
  for (const l of nameLines) {
    y += 64;
    ctx.fillText(l, P, y);
    y += 8;
  }
  ctx.fillStyle = pal.muted;
  ctx.font = `500 32px ${body}`;
  for (const l of subLines) {
    y += 40;
    ctx.fillText(l, P, y);
    y += 4;
  }
  const icon = await loadImage(new URL('favicon.svg', document.baseURI).href).catch(() => null);
  const fy = H - 48;
  let fx = P;
  if (icon) {
    ctx.drawImage(icon, P, fy - 48, 48, 48);
    fx += 62;
  }
  ctx.font = `500 27px ${body}`;
  ctx.fillText(SITE_LINE, fx, fy - 14);
  if (options.rating && facts.rating != null) {
    const text = `★ ${String(Number(facts.rating.toFixed(1)))}`;
    ctx.font = `600 34px ${display}`;
    const w = ctx.measureText(text).width + 40;
    ctx.fillStyle = pal.accent;
    roundRect(ctx, W - P - w, fy - 52, w, 56, 14);
    ctx.fill();
    ctx.fillStyle = pal.onAccent;
    ctx.fillText(text, W - P - w + 20, fy - 12);
  }
  return { canvas, stepsShown: 0 };
}

export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The card could not be saved.'))), 'image/png'));
}
